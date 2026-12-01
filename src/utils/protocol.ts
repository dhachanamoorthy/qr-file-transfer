/**
 * Wire protocol v3 — binary frames for QR byte mode.
 *
 * Frame (all integers big-endian):
 *   0  u16  magic
 *   2  u8   version
 *   3  u32  session id
 *   7  u32  payload length
 *   11 u16  symbol size
 *   13 u16  block number
 *   15 u32  symbol id (esi)
 *   19 ...  symbol (symbol size bytes)
 *
 * Payload (what the fountain code carries):
 *   u8 flags | u16 name length | name | u8 type length | type |
 *   32 bytes SHA-256 of the original file | body (gzipped if FLAG_GZIP)
 */

export const HEADER_SIZE = 19;
const MAGIC = 0xf751;
const VERSION = 3;
const FLAG_GZIP = 1;
const HASH_SIZE = 32;

/** Upper bound on what a receiver will allocate for an incoming transfer */
export const MAX_PAYLOAD_BYTES = 64 * 1024 * 1024;

/** Symbol sizes; each frame is HEADER_SIZE bytes larger */
export const DENSITY_PRESETS = {
  safe: 480,
  fast: 980,
  max: 1450,
} as const;
export type Density = keyof typeof DENSITY_PRESETS;

export interface Frame {
  sessionId: number;
  payloadLength: number;
  symbolSize: number;
  block: number;
  esi: number;
  symbol: Uint8Array;
}

export function encodeFrame(frame: Frame): Uint8Array {
  const out = new Uint8Array(HEADER_SIZE + frame.symbol.length);
  const view = new DataView(out.buffer);
  view.setUint16(0, MAGIC);
  view.setUint8(2, VERSION);
  view.setUint32(3, frame.sessionId);
  view.setUint32(7, frame.payloadLength);
  view.setUint16(11, frame.symbolSize);
  view.setUint16(13, frame.block);
  view.setUint32(15, frame.esi);
  out.set(frame.symbol, HEADER_SIZE);
  return out;
}

/** Returns null for anything that is not a well-formed v3 frame. */
export function decodeFrame(bytes: Uint8Array): Frame | null {
  if (bytes.length <= HEADER_SIZE) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(0) !== MAGIC || view.getUint8(2) !== VERSION) return null;

  const payloadLength = view.getUint32(7);
  const symbolSize = view.getUint16(11);
  if (payloadLength === 0 || payloadLength > MAX_PAYLOAD_BYTES) return null;
  if (symbolSize === 0 || bytes.length !== HEADER_SIZE + symbolSize) return null;

  return {
    sessionId: view.getUint32(3),
    payloadLength,
    symbolSize,
    block: view.getUint16(13),
    esi: view.getUint32(15),
    symbol: bytes.subarray(HEADER_SIZE),
  };
}

export function randomSessionId(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

// ── Payload envelope ─────────────────────────────────────────────────────────

async function transform(
  bytes: Uint8Array,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const piped = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  if (!crypto.subtle) throw new Error('Integrity check requires HTTPS or localhost.');
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource));
}

/** Cut a string to at most `max` UTF-8 bytes, keeping the end (the extension). */
function utf8Tail(text: string, max: number): Uint8Array {
  const encoder = new TextEncoder();
  const chars = Array.from(text);
  while (encoder.encode(chars.join('')).length > max) chars.shift();
  return encoder.encode(chars.join(''));
}

export async function packPayload(name: string, type: string, data: Uint8Array): Promise<Uint8Array> {
  const hash = await sha256(data);

  let body = data;
  let flags = 0;
  if (typeof CompressionStream !== 'undefined') {
    const gzipped = await transform(data, new CompressionStream('gzip'));
    if (gzipped.length < data.length) {
      body = gzipped;
      flags = FLAG_GZIP;
    }
  }

  const nameBytes = utf8Tail(name, 255);
  // A MIME type is only a hint, so drop an oversized one instead of truncating it
  let typeBytes = new TextEncoder().encode(type);
  if (typeBytes.length > 255) typeBytes = new Uint8Array(0);

  const out = new Uint8Array(1 + 2 + nameBytes.length + 1 + typeBytes.length + HASH_SIZE + body.length);
  let o = 0;
  out[o++] = flags;
  out[o++] = nameBytes.length >> 8;
  out[o++] = nameBytes.length & 0xff;
  out.set(nameBytes, o);
  o += nameBytes.length;
  out[o++] = typeBytes.length;
  out.set(typeBytes, o);
  o += typeBytes.length;
  out.set(hash, o);
  o += HASH_SIZE;
  out.set(body, o);
  return out;
}

export interface ReceivedFile {
  name: string;
  type: string;
  data: Uint8Array;
}

/** Throws if the payload is malformed, cannot be decompressed, or fails the hash. */
export async function unpackPayload(payload: Uint8Array): Promise<ReceivedFile> {
  const decoder = new TextDecoder();
  let o = 0;
  const take = (n: number) => {
    if (o + n > payload.length) throw new Error('Payload is truncated');
    const part = payload.subarray(o, o + n);
    o += n;
    return part;
  };

  const flags = take(1)[0];
  const [hi, lo] = take(2);
  const name = decoder.decode(take((hi << 8) | lo));
  const type = decoder.decode(take(take(1)[0]));
  const hash = take(HASH_SIZE);
  const body = payload.subarray(o);

  let data = body;
  if (flags & FLAG_GZIP) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot decompress the file');
    }
    data = await transform(body, new DecompressionStream('gzip'));
  }

  const actual = await sha256(data);
  if (!actual.every((byte, i) => byte === hash[i])) {
    throw new Error('Integrity check failed: the received file is corrupted');
  }

  return { name: name || 'received_file', type: type || 'application/octet-stream', data };
}
