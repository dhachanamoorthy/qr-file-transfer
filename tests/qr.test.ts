// Real QR images through the real decoder. Run with: node --test tests/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { FountainEncoder } from '../src/utils/fountain.ts';
import {
  DENSITY_PRESETS, HEADER_SIZE, encodeFrame, packPayload, unpackPayload,
} from '../src/utils/protocol.ts';
import { acceptFrame, type Session } from '../src/utils/receiver.ts';
import { renderQr } from '../src/utils/qr.ts';

prepareZXingModule({
  overrides: {
    wasmBinary: readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm').buffer as ArrayBuffer,
  },
});

/** Nearest-neighbour upscale, like a QR code photographed at `scale` px per module */
function upscale(rgba: Uint8ClampedArray, size: number, scale: number) {
  const width = size * scale;
  const data = new Uint8ClampedArray(width * width * 4);
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const from = (Math.floor(y / scale) * size + Math.floor(x / scale)) * 4;
      data.set(rgba.subarray(from, from + 4), (y * width + x) * 4);
    }
  }
  return { data, width, height: width, colorSpace: 'srgb' } as ImageData;
}

for (const [name, symbolSize] of Object.entries(DENSITY_PRESETS)) {
  test(`${name} density: binary bytes survive QR encode and decode`, async (t) => {
    let renderMs = 0;
    for (let round = 0; round < 5; round++) {
      const bytes = crypto.getRandomValues(new Uint8Array(HEADER_SIZE + symbolSize));
      const start = performance.now();
      const { rgba, size, version } = renderQr(bytes);
      renderMs += performance.now() - start;

      const [result] = await readBarcodes(upscale(rgba, size, 4), { formats: ['QRCode'] });
      assert.ok(result, 'no QR code found');
      assert.deepEqual(Buffer.from(result.bytes), Buffer.from(bytes));
      if (round === 0) t.diagnostic(`version ${version}`);
    }
    t.diagnostic(`render ${(renderMs / 5).toFixed(1)} ms per frame`);
  });
}

test('a file crosses QR images with missed frames and a sender restart', async () => {
  const data = crypto.getRandomValues(new Uint8Array(20_000));
  const payload = await packPayload('photo.jpg', 'image/jpeg', data);
  const symbolSize = DENSITY_PRESETS.fast;
  let session: Session | null = null;

  const scan = async (sessionId: number, encoder: FountainEncoder, n: number) => {
    const { block, esi } = encoder.position(n);
    const { rgba, size } = renderQr(encodeFrame({
      sessionId, payloadLength: payload.length, symbolSize, block, esi,
      symbol: encoder.symbol(block, esi),
    }));
    const [result] = await readBarcodes(upscale(rgba, size, 3), { formats: ['QRCode'] });
    session = acceptFrame(session, result.bytes, 0);
  };

  // A few frames of an abandoned session must not leak into the next one
  const old = new FountainEncoder(payload, symbolSize, 1);
  for (let n = 0; n < 3; n++) await scan(1, old, n);

  const encoder = new FountainEncoder(payload, symbolSize, 2);
  for (let n = 0; n < 200 && !(session!.id === 2 && session!.decoder.complete); n++) {
    if (n % 3 === 0) continue;
    await scan(2, encoder, n);
  }

  const file = await unpackPayload(session!.decoder.result());
  assert.equal(file.name, 'photo.jpg');
  assert.deepEqual(Buffer.from(file.data), Buffer.from(data));
});
