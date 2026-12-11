// Run with: node --test tests/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FountainEncoder } from '../src/utils/fountain.ts';
import { packPayload, unpackPayload } from '../src/utils/protocol.ts';
import {
  AUDIO_FRAME_SIZE, AUDIO_SYMBOL_SIZE, audioFrameAt, crc16, decodeAudioFrame, encodeAudioFrame,
} from '../src/utils/audioProtocol.ts';
import { acceptDecoded, type Session } from '../src/utils/receiver.ts';
import {
  AudioCodec, type AudioPreset, CODEC_SAMPLE_RATE, DECODE_CHUNK_SAMPLES, estimateFrameSeconds, loadGgwave,
} from '../src/utils/ggwaveCodec.ts';
import { Resampler } from '../src/utils/resample.ts';

function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function randomBytes(length: number, seed: number): Uint8Array {
  const next = random(seed);
  return Uint8Array.from({ length }, () => Math.floor(next() * 256));
}

const sample = (symbol = randomBytes(AUDIO_SYMBOL_SIZE, 1)) => ({
  sessionId: 0xdeadbeef, payloadLength: 123_456, symbolSize: symbol.length,
  block: 513, esi: 40_000, symbol,
});

// ── Frame format ──────────────────────────────────────────────────────────────

test('crc16 matches the CCITT-FALSE check value', () => {
  assert.equal(crc16(new TextEncoder().encode('123456789')), 0x29b1);
});

test('audio frame round-trips every field', () => {
  const frame = sample();
  const bytes = encodeAudioFrame(frame);
  assert.equal(bytes.length, AUDIO_FRAME_SIZE);
  assert.ok(bytes.length <= 140, 'must fit in one ggwave message');
  assert.deepEqual(decodeAudioFrame(bytes), frame);
});

test('audio frame rejects corruption, truncation and foreign data', () => {
  const bytes = encodeAudioFrame(sample());
  for (let i = 0; i < bytes.length; i++) {
    const damaged = bytes.slice();
    damaged[i] ^= 0x10;
    assert.equal(decodeAudioFrame(damaged), null, `flipped bit in byte ${i}`);
  }
  assert.equal(decodeAudioFrame(bytes.subarray(0, bytes.length - 1)), null);
  assert.equal(decodeAudioFrame(new Uint8Array(0)), null);
  assert.equal(decodeAudioFrame(randomBytes(AUDIO_FRAME_SIZE, 9)), null);
});

test('audio frame refuses to encode out-of-range fields', () => {
  assert.throws(() => encodeAudioFrame({ ...sample(), esi: 0x10000 }));
  assert.throws(() => encodeAudioFrame({ ...sample(), payloadLength: 1 << 24 }));
  assert.throws(() => encodeAudioFrame({ ...sample(), symbolSize: 99 }));
});

// ── Fountain code over audio frames ──────────────────────────────────────────

async function frameTransfer(size: number, loss: number, seed: number, firstFrame = 0) {
  const data = randomBytes(size, seed);
  const payload = await packPayload('mélodie.bin', 'application/test', data);
  const encoder = new FountainEncoder(payload, AUDIO_SYMBOL_SIZE, seed);
  const next = random(seed + 1);

  let session: Session | null = null;
  const limit = encoder.layout.totalSymbols * 4 + 100;
  let n = firstFrame;
  for (let sent = 0; sent < limit && !session?.decoder.complete; sent++, n++) {
    if (next() < loss) continue;
    const frame = decodeAudioFrame(audioFrameAt(encoder, seed, payload.length, n));
    assert.ok(frame);
    session = acceptDecoded(session, frame, 0);
  }
  assert.ok(session?.decoder.complete, 'transfer did not complete');
  const file = await unpackPayload(session.decoder.result());
  assert.deepEqual(file.data, data);
  assert.equal(file.name, 'mélodie.bin');
  return n - firstFrame;
}

test('fountain transfer over audio frames survives 40% frame loss', async () => {
  await frameTransfer(5_000, 0.4, 11);
});

test('a receiver that joins late still completes', async () => {
  await frameTransfer(3_000, 0.2, 12, 37);
});

test('transfer still decodes after the 16-bit symbol id wraps', async () => {
  // Frame 70_000 * blocks lands beyond esi 65535; the reduced id must stay consistent
  await frameTransfer(400, 0, 13, 70_000 * 1);
});

// ── Real ggwave loopback ─────────────────────────────────────────────────────

/**
 * Play `wave` through a device running at `deviceRate` and listen to it the way the
 * browser does: 128-sample blocks, resampled to the codec rate, decoded in chunks.
 */
function listen(codec: AudioCodec, wave: Float32Array, deviceRate: number, seed: number): Uint8Array[] {
  const next = random(seed);
  const played = new Resampler(CODEC_SAMPLE_RATE, deviceRate).process(wave);
  const lead = Math.floor(deviceRate * 0.7);
  const tail = Math.floor(deviceRate * 1.2);
  const track = new Float32Array(Math.ceil((lead + played.length + tail) / 128) * 128);
  for (let i = 0; i < track.length; i++) track[i] = (next() - 0.5) * 0.02;
  for (let i = 0; i < played.length; i++) track[lead + i] += played[i] * 0.6;

  const resampler = new Resampler(deviceRate, CODEC_SAMPLE_RATE);
  const chunk = new Float32Array(DECODE_CHUNK_SAMPLES);
  let filled = 0;
  const heard: Uint8Array[] = [];
  for (let i = 0; i < track.length; i += 128) {
    const block = resampler.process(track.slice(i, i + 128));
    for (let o = 0; o < block.length;) {
      const take = Math.min(block.length - o, chunk.length - filled);
      chunk.set(block.subarray(o, o + take), filled);
      filled += take;
      o += take;
      if (filled === chunk.length) {
        filled = 0;
        const bytes = codec.decode(chunk);
        if (bytes) heard.push(bytes);
      }
    }
  }
  return heard;
}

test('resampler keeps a tone at the right frequency across blocks', () => {
  const tone = (rate: number, n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / rate));
  const input = tone(44_100, 4_410);
  const resampler = new Resampler(44_100, 48_000);
  const parts: Float32Array[] = [];
  for (let i = 0; i < input.length; i += 128) parts.push(resampler.process(input.slice(i, i + 128)).slice());
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }

  assert.ok(Math.abs(out.length - 4_800) <= 2, `length ${out.length}`);
  const expected = tone(48_000, out.length);
  let worst = 0;
  for (let i = 1; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - expected[i]));
  assert.ok(worst < 0.05, `worst error ${worst}`);
});

for (const rate of [48_000, 44_100, 32_000]) {
  for (const preset of ['robust', 'balanced', 'fast', 'ultrasound'] as AudioPreset[]) {
    test(`ggwave loopback: ${preset} on a ${rate} Hz device`, async () => {
      const ggwave = await loadGgwave();
      const tx = new AudioCodec(ggwave);
      const rx = new AudioCodec(ggwave);
      const frameBytes = encodeAudioFrame(sample(randomBytes(AUDIO_SYMBOL_SIZE, rate)));

      const wave = tx.encode(frameBytes, preset);
      const seconds = wave.length / CODEC_SAMPLE_RATE;
      const estimate = estimateFrameSeconds(preset, frameBytes.length);
      assert.ok(Math.abs(seconds - estimate) < estimate * 0.3, `air time ${seconds}s vs estimate ${estimate}s`);

      const heard = listen(rx, wave, rate, 5);
      assert.equal(heard.length, 1);
      assert.deepEqual(decodeAudioFrame(heard[0]), decodeAudioFrame(frameBytes));
      tx.free();
      rx.free();
    });
  }
}

test('end to end: a file crosses the air with one frame lost', async () => {
  const ggwave = await loadGgwave();
  const tx = new AudioCodec(ggwave);
  const rx = new AudioCodec(ggwave);

  const data = randomBytes(150, 21);
  const payload = await packPayload('note.txt', 'text/plain', data);
  const encoder = new FountainEncoder(payload, AUDIO_SYMBOL_SIZE, 77);

  let session: Session | null = null;
  const lostFrame = 1;
  for (let n = 0; n < encoder.layout.totalSymbols + 6 && !session?.decoder.complete; n++) {
    if (n === lostFrame) continue;
    const wave = tx.encode(audioFrameAt(encoder, 77, payload.length, n), 'fast');
    for (const bytes of listen(rx, wave, 44_100, n)) {
      const frame = decodeAudioFrame(bytes);
      if (frame) session = acceptDecoded(session, frame, 0);
    }
  }
  assert.ok(session?.decoder.complete, 'file was not recovered');
  assert.deepEqual((await unpackPayload(session.decoder.result())).data, data);
  tx.free();
  rx.free();
});
