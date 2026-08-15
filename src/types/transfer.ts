/**
 * Compact Tuple Protocol Types with Native GZIP Compression
 * 
 * Meta Frame (Stage 1): [sid, -1, fn, originalSize, compressedSize, totalChunks]
 * Data Frame (Stage 2): [seq, data]  <-- Zero metadata overhead in data frames!
 */
export type CompactMetaFrame = [string, -1, string, number, number, number];
export type CompactDataFrame = [number, string];
export type CompactQRFrame = CompactMetaFrame | CompactDataFrame;

export interface LegacyQRFramePayload {
  sid?: string;
  fn?: string;
  size?: number;
  total?: number;
  seq: number;
  data: string;
}

export type ParsedPayload =
  | {
      type: 'meta';
      sid: string;
      fn: string;
      originalSize: number;
      compressedSize: number;
      total: number;
    }
  | { type: 'data'; seq: number; data: string };

export type TransferMode = 'home' | 'send' | 'receive';

export interface FileMetadata {
  name: string;
  originalSize: number;
  compressedSize: number;
  compressionRatio: number;
  type: string;
  totalChunks: number;
  sessionId: string;
  estimatedCycleTimeSec: number;
  chunkSizeUsed: number;
}

export interface TransferProgress {
  receivedChunks: number;
  totalChunks: number;
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  isComplete: boolean;
}
