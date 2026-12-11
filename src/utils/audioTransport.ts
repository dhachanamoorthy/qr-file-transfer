/**
 * Browser audio plumbing: play frames through the speaker, listen on the microphone.
 */
import {
  AudioCodec, type AudioPreset, CODEC_SAMPLE_RATE, DECODE_CHUNK_SAMPLES, loadGgwave,
} from './ggwaveCodec.ts';
import { Resampler } from './resample.ts';

/** Silence between two messages, so the receiver sees a clean end marker */
const GAP_MS = 250;

export interface TransmitOptions {
  /** The n-th frame of the endless fountain stream */
  frameAt: (n: number) => Uint8Array;
  preset: AudioPreset;
  /** First frame to send, so pause/resume continues where it stopped */
  startAt: number;
  /** Called when a frame starts playing */
  onFrame: (n: number) => void;
}

export class AudioTransmitter {
  private ctx: AudioContext | null = null;
  private codec: AudioCodec | null = null;
  private source: AudioBufferSourceNode | null = null;
  private running = false;
  private gapTimer = 0;
  private wake: (() => void) | null = null;

  async start(options: TransmitOptions): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const ggwave = await loadGgwave();
      if (!this.running) return;
      const ctx = new AudioContext();
      this.ctx = ctx;
      await ctx.resume();
      this.codec = new AudioCodec(ggwave);
    } catch (err) {
      this.stop();
      throw err;
    }
    void this.loop(options);
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.gapTimer);
    this.wake?.();
    try { this.source?.stop(); } catch { /* already stopped */ }
    this.source = null;
    this.codec?.free();
    this.codec = null;
    void this.ctx?.close();
    this.ctx = null;
  }

  private async loop({ frameAt, preset, startAt, onFrame }: TransmitOptions): Promise<void> {
    let n = startAt;
    // Encode the next message while the current one is playing
    let next = this.codec!.encode(frameAt(n), preset);

    while (this.running && this.ctx && this.codec) {
      const samples = next;
      const index = n++;
      onFrame(index);
      const ended = this.play(samples);
      next = this.codec.encode(frameAt(n), preset);
      await ended;
      if (!this.running) return;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
        this.gapTimer = window.setTimeout(resolve, GAP_MS);
      });
    }
  }

  private play(samples: Float32Array): Promise<void> {
    const ctx = this.ctx!;
    // The buffer declares its own rate; the browser resamples it to the device
    const buffer = ctx.createBuffer(1, samples.length, CODEC_SAMPLE_RATE);
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, 0);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    this.source = source;
    return new Promise((resolve) => {
      source.onended = () => resolve();
      source.start();
    });
  }
}

// Collects the microphone's 128-sample blocks and forwards them to the main thread
const TAP_PROCESSOR = `
class Tap extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor('tap', Tap);
`;

export class AudioListener {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private codec: AudioCodec | null = null;

  async start(onBytes: (bytes: Uint8Array) => void, onLevel?: (level: number) => void): Promise<void> {
    if (this.ctx) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Microphone access needs HTTPS or localhost.');
    }

    const ggwave = await loadGgwave();
    // Browser "voice" processing would mangle the tones, so switch it all off
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    this.stream = stream;

    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      await ctx.resume();
      const moduleUrl = URL.createObjectURL(new Blob([TAP_PROCESSOR], { type: 'text/javascript' }));
      try { await ctx.audioWorklet.addModule(moduleUrl); } finally { URL.revokeObjectURL(moduleUrl); }

      const codec = new AudioCodec(ggwave);
      this.codec = codec;
      const resampler = new Resampler(ctx.sampleRate, CODEC_SAMPLE_RATE);

      const chunk = new Float32Array(DECODE_CHUNK_SAMPLES);
      let filled = 0;
      let peak = 0;
      let lastLevel = 0;

      const tap = new AudioWorkletNode(ctx, 'tap');
      tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
        for (let i = 0; i < event.data.length; i++) {
          const v = Math.abs(event.data[i]);
          if (v > peak) peak = v;
        }
        const block = resampler.process(event.data);
        let offset = 0;
        while (offset < block.length) {
          const take = Math.min(block.length - offset, chunk.length - filled);
          chunk.set(block.subarray(offset, offset + take), filled);
          filled += take;
          offset += take;
          if (filled === chunk.length) {
            filled = 0;
            const bytes = codec.decode(chunk);
            if (bytes) onBytes(bytes);
          }
        }
        const now = performance.now();
        if (onLevel && now - lastLevel > 100) {
          onLevel(Math.min(1, peak));
          peak = 0;
          lastLevel = now;
        }
      };

      // A node with no path to the output may never be pulled; mute it instead
      const mute = ctx.createGain();
      mute.gain.value = 0;
      ctx.createMediaStreamSource(stream).connect(tap);
      tap.connect(mute).connect(ctx.destination);
    } catch (err) {
      this.stop();
      throw err;
    }
  }

  stop(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    void this.ctx?.close();
    this.ctx = null;
    this.codec?.free();
    this.codec = null;
  }
}
