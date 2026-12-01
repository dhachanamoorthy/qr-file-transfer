// Run with: node --test tests/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FountainDecoder, FountainEncoder, blockLayout } from '../src/utils/fountain.ts';
import {
  DENSITY_PRESETS,
  decodeFrame,
  encodeFrame,
  packPayload,
  unpackPayload,
} from '../src/utils/protocol.ts';

/** Deterministic PRNG so a failure can be reproduced */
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

/** Send a file through frames with loss and duplicates, return what arrives. */
async function transfer(size: number, symbolSize: number, loss: number, seed: number) {
  const data = randomBytes(size, seed);
  const payload = await packPayload('résumé.bin', 'application/test', data);
  const encoder = new FountainEncoder(payload, symbolSize, seed);
  const next = random(seed + 1);

  let decoder: FountainDecoder | null = null;
  let delivered = 0;
  const limit = encoder.layout.totalSymbols * 5 + 200;

  for (let n = 0; n < limit && !decoder?.complete; n++) {
    if (next() < loss) continue;
    const { block, esi } = encoder.position(n);
    const wire = encodeFrame({
      sessionId: seed,
      payloadLength: payload.length,
      symbolSize,
      block,
      esi,
      symbol: encoder.symbol(block, esi),
    });

    const frame = decodeFrame(wire)!;
    decoder ??= new FountainDecoder(frame.payloadLength, frame.symbolSize, frame.sessionId);
    decoder.add(frame.block, frame.esi, frame.symbol);
    delivered++;
    if (next() < 0.1) assert.equal(decoder.add(frame.block, frame.esi, frame.symbol), false);
  }

  assert.ok(decoder?.complete, 'transfer did not complete');
  const file = await unpackPayload(decoder.result());
  assert.equal(file.name, 'résumé.bin');
  assert.equal(file.type, 'application/test');
  assert.deepEqual(Buffer.from(file.data), Buffer.from(data));

  return { delivered, symbols: encoder.layout.totalSymbols, blocks: encoder.layout.sizes.length };
}

const T = DENSITY_PRESETS.fast;

for (const loss of [0, 0.2, 0.5]) {
  for (const [label, size] of [
    ['1 byte', 1],
    ['one block', 256 * T - 100],
    ['5 MB', 5 * 1024 * 1024],
  ] as const) {
    test(`round trip: ${label}, ${loss * 100}% loss`, async (t) => {
      const r = await transfer(size, T, loss, 1234 + Math.round(loss * 10));
      const overhead = r.delivered - r.symbols;
      t.diagnostic(`${r.symbols} symbols, ${r.blocks} blocks, ${r.delivered} delivered`);
      // One block needs about 2 extra symbols. With several, delivery continues
      // until the unluckiest block finishes, which costs up to roughly 10%.
      const allowed = r.blocks === 1 ? 8 : r.symbols * 0.12;
      assert.ok(overhead <= allowed, `overhead too high: ${overhead}`);
    });
  }
}

test('decodes from repair symbols alone', () => {
  const payload = randomBytes(10_000, 7);
  const encoder = new FountainEncoder(payload, 100, 7);
  const decoder = new FountainDecoder(payload.length, 100, 7);
  for (let esi = 100; !decoder.complete && esi < 300; esi++) {
    decoder.add(0, esi, encoder.symbol(0, esi));
  }
  assert.deepEqual(Buffer.from(decoder.result()), Buffer.from(payload));
});

test('block layout covers every symbol with blocks of at most 256', () => {
  for (const n of [1, 255, 256, 257, 513, 5351]) {
    const { sizes } = blockLayout(n * 10, 10);
    assert.equal(sizes.reduce((a, b) => a + b, 0), n);
    assert.ok(sizes.every((k) => k >= 1 && k <= 256));
  }
});

test('compressible data is gzipped', async () => {
  const data = new Uint8Array(50_000);
  const payload = await packPayload('zeros', '', data);
  assert.ok(payload.length < 1000);
  assert.equal((await unpackPayload(payload)).data.length, data.length);
});

test('corruption is rejected', async () => {
  const payload = await packPayload('a.bin', '', randomBytes(1000, 3));
  payload[payload.length - 1] ^= 1;
  await assert.rejects(unpackPayload(payload), /Integrity check failed/);
});

test('foreign and truncated frames are ignored', () => {
  assert.equal(decodeFrame(new TextEncoder().encode('https://example.com/some/long/qr')), null);
  const wire = encodeFrame({
    sessionId: 1, payloadLength: 100, symbolSize: 50, block: 0, esi: 0, symbol: new Uint8Array(50),
  });
  assert.equal(decodeFrame(wire.subarray(0, 60)), null);
});
