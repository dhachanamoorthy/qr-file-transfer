/**
 * Wire protocol for the audio transport (data-over-sound).
 *
 * One ggwave message carries at most ~140 bytes, so the audio frame is much
 * smaller than the QR frame in protocol.ts. It carries the same fields and
 * decodes to the same `Frame`, so the fountain code and receiver are shared.
 *
 * Frame (big-endian):
 *   0  u8   magic
 *   1  u32  session id
 *   5  u24  payload length
 *   8  u8   symbol size
 *   9  u16  block number
 *   11 u16  symbol id (esi, wraps at 65536; see audioFrameAt)
 *   13 ...  symbol (symbol size bytes)
 *   end u16 CRC-16/CCITT-FALSE over everything before it
 *
 * ggwave's Reed-Solomon code usually repairs or rejects a damaged message, but a
 * rare corrupted decode would silently poison the fountain decoder, so every
 * frame carries its own CRC.
 */
import type { FountainEncoder } from './fountain.ts';
import type { Frame } from './protocol.ts';

export const AUDIO_HEADER_SIZE = 13;
export const AUDIO_CRC_SIZE = 2;
const MAGIC = 0xa4;

/** Source bytes per frame. Header + CRC bring a frame to 111 bytes, under ggwave's 140 */
export const AUDIO_SYMBOL_SIZE = 96;
export const AUDIO_FRAME_SIZE = AUDIO_HEADER_SIZE + AUDIO_SYMBOL_SIZE + AUDIO_CRC_SIZE;

/** Hard limit: at ~20 B/s a file this size already takes over 14 hours */
export const MAX_AUDIO_PAYLOAD_BYTES = 1024 * 1024;
/** Above this size the UI recommends QR instead */
export const AUDIO_RECOMMENDED_BYTES = 20 * 1024;

const ESI_MODULUS = 0x10000;

export function crc16(bytes: Uint8Array): number {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

export function encodeAudioFrame(frame: Frame): Uint8Array {
  const { sessionId, payloadLength, symbolSize, block, esi, symbol } = frame;
  if (symbolSize > 255 || symbol.length !== symbolSize) throw new Error('Invalid symbol size');
  if (payloadLength >= 1 << 24) throw new Error('Payload too large for an audio frame');
  if (block >= 0x10000 || esi >= ESI_MODULUS) throw new Error('Block or symbol id out of range');

  const out = new Uint8Array(AUDIO_HEADER_SIZE + symbolSize + AUDIO_CRC_SIZE);
  const view = new DataView(out.buffer);
  view.setUint8(0, MAGIC);
  view.setUint32(1, sessionId);
  view.setUint8(5, payloadLength >>> 16);
  view.setUint16(6, payloadLength & 0xffff);
  view.setUint8(8, symbolSize);
  view.setUint16(9, block);
  view.setUint16(11, esi);
  out.set(symbol, AUDIO_HEADER_SIZE);
  view.setUint16(out.length - AUDIO_CRC_SIZE, crc16(out.subarray(0, out.length - AUDIO_CRC_SIZE)));
  return out;
}

/** Returns null for anything that is not an intact audio frame. */
export function decodeAudioFrame(bytes: Uint8Array): Frame | null {
  if (bytes.length < AUDIO_HEADER_SIZE + 1 + AUDIO_CRC_SIZE) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== MAGIC) return null;

  const symbolSize = view.getUint8(8);
  if (symbolSize === 0 || bytes.length !== AUDIO_HEADER_SIZE + symbolSize + AUDIO_CRC_SIZE) return null;
  const body = bytes.subarray(0, bytes.length - AUDIO_CRC_SIZE);
  if (view.getUint16(bytes.length - AUDIO_CRC_SIZE) !== crc16(body)) return null;

  const payloadLength = (view.getUint8(5) << 16) | view.getUint16(6);
  if (payloadLength === 0 || payloadLength > MAX_AUDIO_PAYLOAD_BYTES) return null;

  return {
    sessionId: view.getUint32(1),
    payloadLength,
    symbolSize,
    block: view.getUint16(9),
    esi: view.getUint16(11),
    symbol: bytes.subarray(AUDIO_HEADER_SIZE, AUDIO_HEADER_SIZE + symbolSize),
  };
}

/**
 * The n-th frame of the endless stream. The symbol id is reduced *before* the
 * symbol is generated, so sender and receiver always agree on the coefficients
 * even after the 16-bit id wraps (which only repeats a symbol).
 */
export function audioFrameAt(
  encoder: FountainEncoder,
  sessionId: number,
  payloadLength: number,
  n: number,
): Uint8Array {
  const position = encoder.position(n);
  const block = position.block;
  const esi = position.esi % ESI_MODULUS;
  return encodeAudioFrame({
    sessionId, payloadLength, symbolSize: encoder.symbolSize, block, esi,
    symbol: encoder.symbol(block, esi),
  });
}
