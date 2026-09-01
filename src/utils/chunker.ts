import {
  FirstChunkFrame,
  DataChunkFrame,
  DirectChunkFrame,
  CompactQRFrame,
  ParsedPayload,
  LegacyQRFramePayload,
} from '../types/transfer';

// ─────────────────────────────────────────────────────────────────────────────
// BASE45 ENCODING  (RFC 9285)
// ─────────────────────────────────────────────────────────────────────────────
//
// WHY BASE45?
//   Every Base45 character belongs to the QR alphanumeric set
//   (0-9, A-Z, space, $, %, *, +, -, ., /, :).
//   When the entire QR payload only uses these 45 chars, the QR encoder
//   automatically selects ALPHANUMERIC mode, which stores ~40% more data
//   per QR version than BYTE mode.
//
//   Net vs current Base64+byte mode:
//     Base64+byte:  6 data bits per 8 QR bits  → 75% efficiency
//     Base45+alpha: 5.49 data bits per 5.5 QR bits → ~99% efficiency
//     ≈ 20-25% more data per QR code → proportionally fewer chunks.
//
// ALPHABET (45 chars, all in QR alphanumeric mode):
const B45 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

// Precomputed decode lookup  (char-code → value, 0xFF = invalid)
const B45_DEC = new Uint8Array(128).fill(0xff);
for (let i = 0; i < B45.length; i++) B45_DEC[B45.charCodeAt(i)] = i;

/**
 * Encode raw bytes → Base45 string.
 * 2 bytes → 3 chars (range 0-65535 fits in 45^3 = 91125).
 * 1 remaining byte → 2 chars.
 */
export function base45Encode(data: Uint8Array): string {
  let out = '';
  for (let i = 0; i < data.length; i += 2) {
    if (i + 1 < data.length) {
      const n = (data[i] << 8) | data[i + 1];          // 16-bit value
      out += B45[n % 45] + B45[Math.floor(n / 45) % 45] + B45[Math.floor(n / 2025)];
    } else {
      const n = data[i];                                  // last single byte
      out += B45[n % 45] + B45[Math.floor(n / 45)];
    }
  }
  return out;
}

/**
 * Decode Base45 string → raw bytes.
 * Invalid chars are treated as 0 (graceful degradation).
 */
export function base45Decode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i += 3) {
    const c0 = B45_DEC[s.charCodeAt(i)     & 0x7f] ?? 0;
    const c1 = B45_DEC[s.charCodeAt(i + 1) & 0x7f] ?? 0;
    if (i + 2 < s.length) {
      const c2 = B45_DEC[s.charCodeAt(i + 2) & 0x7f] ?? 0;
      const n = c0 + c1 * 45 + c2 * 2025;
      out.push((n >> 8) & 0xff, n & 0xff);
    } else {
      // last 2 chars → 1 byte
      out.push((c0 + c1 * 45) & 0xff);
    }
  }
  return new Uint8Array(out);
}

// ─────────────────────────────────────────────────────────────────────────────
// Compression / Decompression  (browser-native GZIP)
// ─────────────────────────────────────────────────────────────────────────────

export async function compressBuffer(buffer: ArrayBuffer): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(new Uint8Array(buffer) as unknown as BufferSource);
      writer.close();
      const ab = await new Response(cs.readable).arrayBuffer();
      return new Uint8Array(ab);
    } catch (e) {
      console.warn('GZIP compression failed, sending raw:', e);
    }
  }
  return new Uint8Array(buffer);
}

export async function decompressBuffer(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(bytes as unknown as BufferSource);
      writer.close();
      const ab = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(ab);
    } catch (e) {
      console.warn('Decompression skipped (may be raw binary):', e);
    }
  }
  return bytes;
}

// ─────────────────────────────────────────────────────────────────────────────
// QR Capacity helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Default chunk target: version 11 alphanumeric (~350 raw bytes, reliable mobile scan) */
export const DEFAULT_CHUNK_SIZE_BYTES = 300;

/**
 * Adaptive chunk size for Base45 + alphanumeric mode, EC=L.
 * Formula: 1 CSS-pixel of QR display ≈ 1.05 raw bytes of capacity.
 * Clamps to a range that keeps QR version between 9 and 16.
 */
export function calculateAdaptiveChunkSize(qrWidthPx: number): number {
  const bytes = Math.floor(qrWidthPx * 1.05);
  return Math.min(Math.max(bytes, 200), 520);
}

/**
 * Rough QR version estimate for a payload string in alphanumeric mode, EC=L.
 * (Alphanumeric capacities at EC=L: v9=312, v11=416, v13=548, v15=732, v18=1022)
 */
export function estimateQRVersion(alphanumericChars: number): number {
  if (alphanumericChars <=  77) return  3;
  if (alphanumericChars <= 154) return  5;
  if (alphanumericChars <= 208) return  7;
  if (alphanumericChars <= 260) return  8;
  if (alphanumericChars <= 312) return  9;
  if (alphanumericChars <= 364) return 10;
  if (alphanumericChars <= 416) return 11;
  if (alphanumericChars <= 474) return 12;
  if (alphanumericChars <= 548) return 13;
  if (alphanumericChars <= 632) return 14;
  if (alphanumericChars <= 732) return 15;
  return 16;
}

// ─────────────────────────────────────────────────────────────────────────────
// Session ID  (6 uppercase alphanumeric — never contains ':')
// ─────────────────────────────────────────────────────────────────────────────

export function generateSessionId(): string {
  const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const rand = new Uint8Array(6);
  crypto.getRandomValues(rand);
  return Array.from(rand, (b) => CHARS[b % 36]).join('');
}

// ─────────────────────────────────────────────────────────────────────────────
// Filename sanitization  (must contain only QR alphanumeric chars: A-Z 0-9 . -)
// ─────────────────────────────────────────────────────────────────────────────

export function sanitizeFilenameForWire(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9.\-]/g, '-')   // replace anything unsafe with dash
    .replace(/-{2,}/g, '-')            // collapse consecutive dashes
    .slice(0, 32);                     // cap length to save QR payload space
}

// ─────────────────────────────────────────────────────────────────────────────
// Wire frame serialization
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Serialize a frame tuple → wire string.
 * ALL characters are from the QR alphanumeric set → library picks alphanumeric mode.
 *
 * First frame:   SID:0:TOTAL:FPS:SAFENAME:B45DATA
 * Compact frame: SID:SEQ:TOTAL:B45DATA
 */
export function serializeFrame(frame: DirectChunkFrame): string {
  if (frame.length === 6) {
    // [sid, 0, total, fn, fps, b45]
    return `${frame[0]}:${frame[1]}:${frame[2]}:${frame[3]}:${frame[4]}:${frame[5]}`;
  }
  // [sid, seq, total, b45]
  return `${frame[0]}:${frame[1]}:${frame[2]}:${frame[3]}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Frame slicing
// ─────────────────────────────────────────────────────────────────────────────

export interface PreparedStream {
  dataFrames:     DirectChunkFrame[];
  allFrames:      CompactQRFrame[];
  originalSize:   number;
  compressedSize: number;
}

export function sliceFileIntoCompactPayloads(
  file: File,
  _originalSize: number,
  compressedBytes: Uint8Array,
  sessionId: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE_BYTES,
  fps: number = 5,
): PreparedStream {
  const compressedSize = compressedBytes.length;
  const totalChunks = Math.max(1, Math.ceil(compressedSize / chunkSize));
  const safeName = sanitizeFilenameForWire(file.name);
  const dataFrames: DirectChunkFrame[] = [];

  for (let seq = 0; seq < totalChunks; seq++) {
    const start = seq * chunkSize;
    const end   = Math.min(start + chunkSize, compressedSize);
    const b45   = base45Encode(compressedBytes.subarray(start, end));

    if (seq === 0) {
      // First frame carries filename + fps so receiver can save correctly
      const frame: FirstChunkFrame = [sessionId, 0, totalChunks, safeName, fps, b45] as const;
      dataFrames.push(frame);
    } else {
      // Compact — no fn/fps overhead on every subsequent frame
      const frame: DataChunkFrame = [sessionId, seq, totalChunks, b45] as const;
      dataFrames.push(frame);
    }
  }

  return { dataFrames, allFrames: dataFrames, originalSize: _originalSize, compressedSize };
}

// ─────────────────────────────────────────────────────────────────────────────
// Frame parser  (new colon format + legacy JSON fallback)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse a raw QR string into a structured payload.
 * Supports:
 *   1. New colon-delimited Base45 format (Protocol v2)
 *   2. Legacy JSON Base64 format (Protocol v1 – backward compat)
 */
export function parseQRFramePayload(rawText: string): ParsedPayload | null {
  if (!rawText || rawText.length < 4) return null;

  // ── Protocol v2: colon-delimited ─────────────────────────────────────────
  // Detect: does not start with '[' or '{', and contains at least two ':'
  if (!rawText.startsWith('[') && !rawText.startsWith('{') && rawText.includes(':')) {
    // Split: SID is always first (no colon), SEQ and TOTAL are digits.
    // B45DATA (last field) may contain ':' — rejoin everything after known fields.
    const parts = rawText.split(':');
    if (parts.length >= 4) {
      const sid   = parts[0];
      const seq   = parseInt(parts[1], 10);
      const total = parseInt(parts[2], 10);

      if (!sid || sid.length < 1 || isNaN(seq) || isNaN(total) || total <= 0) return null;

      if (seq === 0 && parts.length >= 6) {
        // First frame: SID:0:TOTAL:FPS:SAFENAME:B45DATA
        const fps  = parseInt(parts[3], 10) || 5;
        const fn   = parts[4];
        const data = parts.slice(5).join(':'); // B45 data may contain ':'
        if (!data) return null;
        return { sid, seq, total, fn, fps, data, encoding: 'base45' };
      } else {
        // Compact frame: SID:SEQ:TOTAL:B45DATA
        const data = parts.slice(3).join(':');
        if (!data) return null;
        return { sid, seq, total, fn: '', fps: 0, data, encoding: 'base45' };
      }
    }
    return null;
  }

  // ── Protocol v1: JSON Base64 ──────────────────────────────────────────────
  try {
    const parsed = JSON.parse(rawText);

    if (Array.isArray(parsed) && parsed.length >= 4) {
      const sid   = String(parsed[0]);
      const seq   = Number(parsed[1]);
      const total = Number(parsed[2]);

      if (parsed.length >= 6) {
        return { sid, seq, total, fn: String(parsed[3]), fps: Number(parsed[4]) || 5, data: String(parsed[5]), encoding: 'base64' };
      }
      return { sid, seq, total, fn: '', fps: 0, data: String(parsed[3]), encoding: 'base64' };
    }

    // Legacy JSON object
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const leg = parsed as LegacyQRFramePayload;
      if (typeof leg.seq === 'number' && typeof leg.data === 'string') {
        return { sid: leg.sid || '', seq: leg.seq, total: leg.total || 1, fn: leg.fn || '', fps: 0, data: leg.data, encoding: 'base64' };
      }
    }
  } catch { /* ignore */ }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Decode chunk bytes  (dispatch on encoding field)
// ─────────────────────────────────────────────────────────────────────────────

/** Decode the data field from a ParsedPayload into raw bytes. */
export function decodeChunkData(payload: ParsedPayload): Uint8Array {
  if (payload.encoding === 'base45') {
    return base45Decode(payload.data);
  }
  // Legacy base64
  const bin = atob(payload.data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reassembly + download
// ─────────────────────────────────────────────────────────────────────────────

export async function downloadReassembledFile(
  chunksMap: Map<number, Uint8Array>,
  fileName: string,
  mimeType = 'application/octet-stream',
): Promise<void> {
  const keys = Array.from(chunksMap.keys()).sort((a, b) => a - b);

  let totalLen = 0;
  for (const k of keys) totalLen += chunksMap.get(k)!.length;

  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const k of keys) {
    const chunk = chunksMap.get(k)!;
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  const decompressed = await decompressBuffer(combined);

  const ab = decompressed.buffer.slice(
    decompressed.byteOffset,
    decompressed.byteOffset + decompressed.byteLength,
  ) as ArrayBuffer;

  const blob = new Blob([ab], { type: mimeType });
  const url  = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href     = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

// ─────────────────────────────────────────────────────────────────────────────
// Formatting
// ─────────────────────────────────────────────────────────────────────────────

export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(Math.max(0, decimals)))} ${sizes[i]}`;
}
