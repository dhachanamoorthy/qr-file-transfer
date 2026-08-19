import {
  FirstChunkFrame,
  DataChunkFrame,
  DirectChunkFrame,
  CompactQRFrame,
  ParsedPayload,
  LegacyQRFramePayload,
} from '../types/transfer';

/** Default byte size per chunk – small enough for clean 1-shot mobile decode */
export const DEFAULT_CHUNK_SIZE_BYTES = 300;

// ---------------------------------------------------------------------------
// Compression / Decompression
// ---------------------------------------------------------------------------

export async function compressBuffer(buffer: ArrayBuffer): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(new Uint8Array(buffer) as unknown as BufferSource);
      writer.close();
      const blob = await new Response(cs.readable).blob();
      const ab = await blob.arrayBuffer();
      return new Uint8Array(ab);
    } catch (e) {
      console.warn('GZIP compression fallback – sending uncompressed:', e);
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
      const blob = await new Response(ds.readable).blob();
      const ab = await blob.arrayBuffer();
      return new Uint8Array(ab);
    } catch (e) {
      console.warn('Decompression skipped (raw binary?):', e);
    }
  }
  return bytes;
}

// ---------------------------------------------------------------------------
// Chunk size / QR version helpers
// ---------------------------------------------------------------------------

export function calculateAdaptiveChunkSize(qrWidthPx: number): number {
  // ~1.4 bytes per pixel keeps us in QR version ≤ 10 for fast mobile decode
  const computed = Math.floor(qrWidthPx * 1.4);
  return Math.min(Math.max(computed, 200), 600);
}

export function estimateQRVersion(payloadLength: number): number {
  if (payloadLength <= 100) return 3;
  if (payloadLength <= 250) return 7;
  if (payloadLength <= 450) return 11;
  if (payloadLength <= 700) return 16;
  if (payloadLength <= 1000) return 20;
  return 25;
}

// ---------------------------------------------------------------------------
// Session ID
// ---------------------------------------------------------------------------

export function generateSessionId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const rand = new Uint8Array(8);
  crypto.getRandomValues(rand);
  return Array.from(rand, (b) => chars[b % chars.length]).join('');
}

// ---------------------------------------------------------------------------
// Binary ↔ Base64
// ---------------------------------------------------------------------------

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  // Use a chunked approach to avoid call-stack overflow on large arrays
  const CHUNK = 8192;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------------------
// Frame slicing
//
// Protocol:
//   seq === 0  → [sid, 0, total, fn, fps, data]   ← carries filename & fps
//   seq  > 0   → [sid, seq, total, data]            ← compact, no fn/fps
// ---------------------------------------------------------------------------

export interface PreparedStream {
  dataFrames: DirectChunkFrame[];
  allFrames: CompactQRFrame[];
  originalSize: number;
  compressedSize: number;
}

export function sliceFileIntoCompactPayloads(
  file: File,
  _originalSize: number,
  compressedBytes: Uint8Array,
  sessionId: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE_BYTES,
  fps: number = 8,
): PreparedStream {
  const compressedSize = compressedBytes.length;
  const totalChunks = Math.ceil(compressedSize / chunkSize) || 1;
  const dataFrames: DirectChunkFrame[] = [];

  for (let seq = 0; seq < totalChunks; seq++) {
    const start = seq * chunkSize;
    const end = Math.min(start + chunkSize, compressedSize);
    const b64 = uint8ArrayToBase64(compressedBytes.subarray(start, end));

    if (seq === 0) {
      // First frame: include filename & fps so receiver can save with correct name
      const frame: FirstChunkFrame = [sessionId, 0, totalChunks, file.name, fps, b64];
      dataFrames.push(frame);
    } else {
      // Subsequent frames: compact tuple – no fn/fps overhead
      const frame: DataChunkFrame = [sessionId, seq, totalChunks, b64];
      dataFrames.push(frame);
    }
  }

  return { dataFrames, allFrames: dataFrames, originalSize: _originalSize, compressedSize };
}

// ---------------------------------------------------------------------------
// Frame parser
// ---------------------------------------------------------------------------

export function parseQRFramePayload(rawText: string): ParsedPayload | null {
  try {
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) {
      // Legacy JSON object fallback
      if (parsed && typeof parsed === 'object') {
        const leg = parsed as LegacyQRFramePayload;
        if (typeof leg.seq === 'number' && typeof leg.data === 'string') {
          return { sid: leg.sid || 'session', seq: leg.seq, total: leg.total || 1, fn: leg.fn || '', fps: 0, data: leg.data };
        }
      }
      return null;
    }

    if (parsed.length >= 6) {
      // First-frame format: [sid, 0, total, fn, fps, data]
      return {
        sid:   String(parsed[0]),
        seq:   Number(parsed[1]),
        total: Number(parsed[2]),
        fn:    String(parsed[3]),
        fps:   Number(parsed[4]) || 0,
        data:  String(parsed[5]),
      };
    }

    if (parsed.length >= 4) {
      // Compact format: [sid, seq, total, data]
      return {
        sid:   String(parsed[0]),
        seq:   Number(parsed[1]),
        total: Number(parsed[2]),
        fn:    '',   // not present in compact frame
        fps:   0,
        data:  String(parsed[3]),
      };
    }
  } catch {
    /* ignore non-JSON noise */
  }
  return null;
}

// ---------------------------------------------------------------------------
// Download helper
// ---------------------------------------------------------------------------

export async function downloadReassembledFile(
  chunksMap: Map<number, Uint8Array>,
  fileName: string,
  mimeType: string = 'application/octet-stream',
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

  // Slice to get a plain ArrayBuffer (not SharedArrayBuffer)
  const ab = decompressed.buffer.slice(
    decompressed.byteOffset,
    decompressed.byteOffset + decompressed.byteLength,
  ) as ArrayBuffer;

  const blob = new Blob([ab], { type: mimeType });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;   // exact original filename with extension
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(Math.max(0, decimals)))} ${sizes[i]}`;
}
