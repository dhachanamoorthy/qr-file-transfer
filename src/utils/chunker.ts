import {
  CompactDataFrame,
  CompactMetaFrame,
  CompactQRFrame,
  ParsedPayload,
  LegacyQRFramePayload
} from '../types/transfer';
import { getPacketChunkIndices, xorByteArrays } from './fountain';

/** Default fallback byte size per chunk if not specified */
export const DEFAULT_CHUNK_SIZE_BYTES = 500;

/**
 * Calculate adaptive chunk size based on QR container display width (in px)
 */
export function calculateAdaptiveChunkSize(qrWidthPx: number): number {
  const computed = Math.floor(qrWidthPx * 2.5);
  return Math.min(Math.max(computed, 300), 1200);
}

/**
 * Estimate QR Version (1 to 40) based on payload string length with Level L EC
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
}

/**
 * Slice file into Zero-Metadata Stream Frames (Meta Frame + Systematic/Fountain Data Frames)
 */
export function sliceFileIntoCompactPayloads(
  file: File,
  buffer: ArrayBuffer,
  sessionId: string,
  chunkSize: number = DEFAULT_CHUNK_SIZE_BYTES
): PreparedStream {
  const bytes = new Uint8Array(buffer);
  const totalSize = bytes.length;
  const totalChunks = Math.ceil(totalSize / chunkSize) || 1;
  const rawChunks: Uint8Array<any>[] = [];

  // Slice raw chunks
  for (let i = 0; i < totalChunks; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, totalSize);
    const chunk = new Uint8Array(end - start);
    chunk.set(bytes.subarray(start, end));
    rawChunks.push(chunk);
  }

  const dataFrames: CompactDataFrame[] = [];

  // 1. Systematic Packets (k = 0 to N-1): [seq, base64Data] (ZERO metadata overhead!)
  for (let seq = 0; seq < totalChunks; seq++) {
    const base64Data = uint8ArrayToBase64(rawChunks[seq]);
    dataFrames.push([seq, base64Data]);
  }

  // 2. Fountain Parity Packets (k = N to N + max(N*0.5, 20)): XOR combinations
  const parityCount = Math.max(Math.floor(totalChunks * 0.5), 10);
  for (let p = 0; p < parityCount; p++) {
    const packetIndex = totalChunks + p;
    const indices = getPacketChunkIndices(packetIndex, totalChunks);
    
    // XOR constituent chunks
    let xorAcc = new Uint8Array(rawChunks[indices[0]].length);
    xorAcc.set(rawChunks[indices[0]]);
    for (let idx = 1; idx < indices.length; idx++) {
      xorAcc = xorByteArrays(xorAcc, rawChunks[indices[idx]]);
    }

    const base64XorData = uint8ArrayToBase64(xorAcc);
    // Compact Data Frame tuple: [seq, base64Data]
    dataFrames.push([packetIndex, base64XorData]);
  }

  // Meta Frame tuple: [sid, -1, fn, size, total] (Scanned in Stage 1)
  const metaFrame: CompactMetaFrame = [sessionId, -1, file.name, totalSize, totalChunks];

  const allFrames: CompactQRFrame[] = [metaFrame, ...dataFrames];

  return {
    metaFrame,
    dataFrames,
    allFrames,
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
      if (parsed.length >= 5 && parsed[1] === -1) {
        // Compact Meta Frame: ["sid", -1, "fn", size, total]
        return {
          type: 'meta',
          sid: String(parsed[0]),
          fn: String(parsed[2]),
          size: Number(parsed[3]),
          total: Number(parsed[4]),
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
    }

    // Case 2: Legacy JSON Object Payload
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const legacy = parsed as LegacyQRFramePayload;
      if (typeof legacy.fn === 'string' && typeof legacy.size === 'number' && typeof legacy.total === 'number') {
        return {
          type: 'meta',
          sid: legacy.sid || 'legacy',
          fn: legacy.fn,
          size: legacy.size,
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
    // Decoding/parsing error or non-JSON frame
  }
  return null;
}

/**
 * Reassemble an ordered map of chunks into a single Blob and trigger browser download
 */
export function downloadReassembledFile(
  chunksMap: Map<number, Uint8Array>,
  fileName: string,
  mimeType: string = 'application/octet-stream'
): void {
  const sortedSeqKeys = Array.from(chunksMap.keys()).sort((a, b) => a - b);
  const slices: ArrayBuffer[] = sortedSeqKeys.map((key) => {
    const u8 = chunksMap.get(key)!;
    return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
  });
  const blob = new Blob(slices, { type: mimeType });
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
