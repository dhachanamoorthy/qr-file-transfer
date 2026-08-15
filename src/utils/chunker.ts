import { QRFramePayload } from '../types/transfer';

/** Default byte size per QR frame (~500 bytes to keep low-density QR code) */
export const CHUNK_SIZE_BYTES = 500;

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

/**
 * Slice an ArrayBuffer into uniform QRFramePayload objects
 */
export function sliceFileIntoChunks(
  file: File,
  buffer: ArrayBuffer,
  sessionId: string,
  chunkSize: number = CHUNK_SIZE_BYTES
): QRFramePayload[] {
  const bytes = new Uint8Array(buffer);
  const totalSize = bytes.length;
  const totalChunks = Math.ceil(totalSize / chunkSize) || 1;
  const chunks: QRFramePayload[] = [];

  for (let seq = 0; seq < totalChunks; seq++) {
    const start = seq * chunkSize;
    const end = Math.min(start + chunkSize, totalSize);
    const slice = bytes.subarray(start, end);
    const base64Data = uint8ArrayToBase64(slice);

    chunks.push({
      sid: sessionId,
      fn: file.name,
      size: totalSize,
      total: totalChunks,
      seq,
      data: base64Data,
    });
  }

  return chunks;
}

/**
 * Safely parse a raw decoded string into a QRFramePayload object
 */
export function parseQRFramePayload(rawText: string): QRFramePayload | null {
  try {
    const payload = JSON.parse(rawText) as QRFramePayload;
    if (
      payload &&
      typeof payload.sid === 'string' &&
      typeof payload.fn === 'string' &&
      typeof payload.size === 'number' &&
      typeof payload.total === 'number' &&
      typeof payload.seq === 'number' &&
      typeof payload.data === 'string'
    ) {
      return payload;
    }
  } catch {
    // Parsing error or non-JSON QR payload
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
