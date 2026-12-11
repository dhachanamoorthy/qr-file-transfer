/**
 * Thin, DOM-free wrapper around ggwave (FSK data-over-sound, WASM).
 * Kept separate from the browser audio plumbing so it can be tested in Node.
 */

export type AudioPreset = 'robust' | 'balanced' | 'fast' | 'ultrasound';

interface PresetInfo {
  label: string;
  protocol: string;
  description: string;
  /** Measured air time of one message: seconds ≈ base + perByte * bytes */
  base: number;
  perByte: number;
}

export const AUDIO_PRESETS: Record<AudioPreset, PresetInfo> = {
  robust: {
    label: 'Robust',
    protocol: 'GGWAVE_PROTOCOL_AUDIBLE_NORMAL',
    description: 'Slowest and most tolerant of noise and distance.',
    base: 1.06, perByte: 0.0889,
  },
  balanced: {
    label: 'Balanced',
    protocol: 'GGWAVE_PROTOCOL_AUDIBLE_FAST',
    description: 'Good default for a quiet room.',
    base: 0.9, perByte: 0.06,
  },
  fast: {
    label: 'Fast',
    protocol: 'GGWAVE_PROTOCOL_AUDIBLE_FASTEST',
    description: 'Roughly twice as fast; needs devices close together.',
    base: 0.8, perByte: 0.03,
  },
  ultrasound: {
    label: 'Ultrasound',
    protocol: 'GGWAVE_PROTOCOL_ULTRASOUND_FAST',
    description: 'Mostly inaudible, but many speakers and microphones cannot reproduce it.',
    base: 0.9, perByte: 0.06,
  },
};

/** Seconds of air time for one frame, an estimate from measurements. */
export function estimateFrameSeconds(preset: AudioPreset, frameBytes: number): number {
  const { base, perByte } = AUDIO_PRESETS[preset];
  return base + perByte * frameBytes;
}

/** ggwave always runs at this rate; the device rate is bridged by the transport */
export const CODEC_SAMPLE_RATE = 48_000;

/** Samples per decode call: ggwave's default `samplesPerFrame` */
export const DECODE_CHUNK_SAMPLES = 1024;

// The ggwave module is a few hundred KB of WASM: load it on first use only
let loading: Promise<any> | null = null;

export function loadGgwave(): Promise<any> {
  if (!loading) {
    loading = import('ggwave').then(async (mod) => {
      const factory = (mod as any).default ?? mod;
      const ggwave = await factory();
      ggwave.disableLog?.();
      return ggwave;
    });
    loading.catch(() => { loading = null; });
  }
  return loading;
}

export class AudioCodec {
  private readonly ggwave: any;
  private readonly instance: number;

  constructor(ggwave: any) {
    // Default parameters already use CODEC_SAMPLE_RATE for input and output
    const parameters = ggwave.getDefaultParameters();
    this.ggwave = ggwave;
    this.instance = ggwave.init(parameters);
  }

  /** Mono Float32 samples, at CODEC_SAMPLE_RATE, that play `bytes` (at most ~140) as sound. */
  encode(bytes: Uint8Array, preset: AudioPreset, volume = 50): Float32Array {
    const protocol = this.ggwave.ProtocolId[AUDIO_PRESETS[preset].protocol];
    const raw: Int8Array = this.ggwave.encode(this.instance, bytes, protocol, volume);
    if (!raw || raw.length === 0) throw new Error('ggwave could not encode this message');
    // The result is the raw bytes of Float32 samples; copy them to an aligned buffer
    return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  }

  /**
   * Feed exactly DECODE_CHUNK_SAMPLES samples at CODEC_SAMPLE_RATE. Returns the message once
   * its last sample has been heard, otherwise null.
   */
  decode(samples: Float32Array): Uint8Array | null {
    const raw: Int8Array | null = this.ggwave.decode(
      this.instance,
      new Int8Array(samples.buffer, samples.byteOffset, samples.byteLength),
    );
    if (!raw || raw.length === 0) return null;
    return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  }

  free(): void {
    this.ggwave.free(this.instance);
  }
}
