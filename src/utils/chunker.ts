import {
  CompactDataFrame,
  CompactMetaFrame,
  CompactQRFrame,
  ParsedPayload,
  LegacyQRFramePayload
} from '../types/transfer';

/** Default fallback byte size per chunk if not specified */
export const DEFAULT_CHUNK_SIZE_BYTES = 500;

/**
 * Compress an ArrayBuffer using native CompressionStream('gzip')
 */
export async function compressBuffer(buffer: ArrayBuffer): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(new Uint8Array(buffer) as unknown as BufferSource);
      writer.close();
      const compressedResponse = new Response(cs.readable);
      const blob = await compressedResponse.blob();
      const arrayBuf = await blob.arrayBuffer();
      const res = new Uint8Array(arrayBuf.byteLength);
      res.set(new Uint8Array(arrayBuf));
      return res;
    } catch (e) {
      console.warn('GZIP compression fallback:', e);
    }
  }
  const res = new Uint8Array(buffer.byteLength);
  res.set(new Uint8Array(buffer));
  return res;
}

/**
 * Decompress a GZIP Uint8Array using native DecompressionStream('gzip')
 */
export async function decompressBuffer(compressedBytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('gzip');
      const writer = ds.writable.getWriter();
      writer.write(compressedBytes as unknown as BufferSource);
      writer.close();
      const decompressedResponse = new Response(ds.readable);
      const blob = await decompressedResponse.blob();
      const arrayBuf = await blob.arrayBuffer();
      const res = new Uint8Array(arrayBuf.byteLength);
      res.set(new Uint8Array(arrayBuf));
      return res;
    } catch (e) {
      console.warn('Decompression skipped (uncompressed or raw binary):', e);
    }
  }
  const res = new Uint8Array(compressedBytes.byteLength);
  res.set(new Uint8Array(compressedBytes));
  return res;
}

/**
 * Calculate adaptive chunk size based on QR container display width (in px)
 */
export function calculateAdaptiveChunkSize(qrWidthPx: number): number {
  const computed = Math.floor(qrWidthPx * 2.5);
  return Math.min(Math.max(computed, 300), 1200);
}

/**
 * Estimate QR Version (1 to 40) based on payload string length with Level M EC
 */
export function estimateQRVersion(payloadLength: number): number {
  if (payloadLength <= 100) return 4;
  if (payloadLength <= 250) return 8;
  if (payloadLength <= 500) return 13;
  if (payloadLength <= 800) return 18;
  if (payloadLength <= 1200) return 23;
  return 28;
}

/**
 * Generate a random 8-character alphanumeric Session ID
 */
export function generateSessionId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  const randomValues = new Uint8Array(8);
  crypto.getRandomValues(randomValues);
  for (let i = 0; i < 8; i++) {
    result += chars[randomValues[i] % chars.length];
  }
  return result;
}

/**
 * Convert Uint8Array to Base64 string safely
 */
export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Convert Base64 string back to Uint8Array safely
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

export interface PreparedStream {
  metaFrame: CompactMetaFrame;
  dataFrames: CompactDataFrame[];
  allFrames: CompactQRFrame[];
  originalSize: number;
  compressedSize: number;
}

/**
 * Slice compressed file buffer into Compact Payloads (Meta Frame + Data Frames)
 */
export function sliceFileIntoCompactPayloads(
  file: File,
  originalSize: number,
  compressedBytes: Uint8Array,
  sessionId: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE_BYTES
): PreparedStream {
  const compressedSize = compressedBytes.length;
  const totalChunks = Math.ceil(compressedSize / chunkSize) || 1;
  const dataFrames: CompactDataFrame[] = [];

  for (let seq = 0; seq < totalChunks; seq++) {
    const start = seq * chunkSize;
    const end = Math.min(start + chunkSize, compressedSize);
    const slice = compressedBytes.subarray(start, end);
    const base64Data = uint8ArrayToBase64(slice);

    // Compact Data Frame tuple: [seq, data] (ZERO metadata overhead!)
    dataFrames.push([seq, base64Data]);
  }

  // Compact Meta Frame tuple: [sid, -1, fn, originalSize, compressedSize, total]
  const metaFrame: CompactMetaFrame = [
    sessionId,
    -1,
    file.name,
    originalSize,
    compressedSize,
    totalChunks,
  ];

  const allFrames: CompactQRFrame[] = [metaFrame, ...dataFrames];

  return {
    metaFrame,
    dataFrames,
    allFrames,
    originalSize,
    compressedSize,
  };
}

/**
 * Safely parse incoming decoded string into a ParsedPayload
 */
export function parseQRFramePayload(rawText: string): ParsedPayload | null {
  try {
    const parsed = JSON.parse(rawText);

    // Case 1: Streamlined Array Tuple
    if (Array.isArray(parsed)) {
      if (parsed.length >= 6 && parsed[1] === -1) {
        // Compact Meta Frame: ["sid", -1, "fn", originalSize, compressedSize, total]
        return {
          type: 'meta',
          sid: String(parsed[0]),
          fn: String(parsed[2]),
          originalSize: Number(parsed[3]),
          compressedSize: Number(parsed[4]),
          total: Number(parsed[5]),
        };
      }

      if (parsed.length >= 2 && typeof parsed[0] === 'number' && typeof parsed[1] === 'string') {
        // Zero-Metadata Data Frame: [seq, "base64Data"]
        return {
          type: 'data',
          seq: Number(parsed[0]),
          data: parsed[1],
        };
      }

      if (parsed.length === 3 && typeof parsed[0] === 'string' && typeof parsed[1] === 'number') {
        // Fallback [sid, seq, data]
        return {
          type: 'data',
          seq: Number(parsed[1]),
          data: parsed[2],
        };
      }
    }

    // Case 2: Legacy JSON Object Payload
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const legacy = parsed as LegacyQRFramePayload;
      if (typeof legacy.fn === 'string' && typeof legacy.size === 'number' && typeof legacy.total === 'number') {
        return {
          type: 'meta',
          sid: legacy.sid || 'legacy',
          fn: legacy.fn,
          originalSize: legacy.size,
          compressedSize: legacy.size,
          total: legacy.total,
        };
      }
      if (typeof legacy.seq === 'number' && typeof legacy.data === 'string') {
        return {
          type: 'data',
          seq: legacy.seq,
          data: legacy.data,
        };
      }
    }
  } catch {
    // Decoding error or non-JSON frame
  }
  return null;
}

/**
 * Reassemble ordered map of compressed chunks, decompress, and trigger browser download
 */
export async function downloadReassembledFile(
  chunksMap: Map<number, Uint8Array>,
  fileName: string,
  mimeType: string = 'application/octet-stream'
): Promise<void> {
  const sortedSeqKeys = Array.from(chunksMap.keys()).sort((a, b) => a - b);
  
  // Combine all compressed chunks into single Uint8Array
  let totalLength = 0;
  for (const key of sortedSeqKeys) {
    totalLength += chunksMap.get(key)!.length;
  }
  
  const combinedCompressed = new Uint8Array(totalLength);
  let offset = 0;
  for (const key of sortedSeqKeys) {
    const chunk = chunksMap.get(key)!;
    combinedCompressed.set(chunk, offset);
    offset += chunk.length;
  }

  // Decompress GZIP buffer
  const decompressedBytes = await decompressBuffer(combinedCompressed);

  const arrayBuf = (decompressedBytes.buffer as ArrayBuffer).slice(
    decompressedBytes.byteOffset,
    decompressedBytes.byteOffset + decompressedBytes.byteLength
  ) as ArrayBuffer;

  const blob = new Blob([arrayBuf], { type: mimeType });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Format bytes into human-readable strings (KB, MB, GB)
 */
export function formatBytes(bytes: number, decimals: number = 2): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}
