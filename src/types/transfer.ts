/**
 * Streamlined Protocol Types with Fountain Code (FEC) Support
 * 
 * Meta Frame (scanned in Stage 1): [sid, -1, fn, size, total]
 * Data Frame (scanned in Stage 2): [seq, data]  <-- ZERO metadata overhead!
 */
export type CompactMetaFrame = [string, -1, string, number, number];
export type CompactDataFrame = [number, string];
export type CompactQRFrame = CompactMetaFrame | CompactDataFrame;

/** Legacy JSON Payload Structure (Fallback compatibility) */
export interface LegacyQRFramePayload {
  sid?: string;
  fn?: string;
  size?: number;
  total?: number;
  seq: number;
  data: string;
}

export type ParsedPayload =
  | { type: 'meta'; sid: string; fn: string; size: number; total: number }
  | { type: 'data'; seq: number; data: string };

export type TransferMode = 'home' | 'send' | 'receive';

export interface FileMetadata {
  name: string;
  size: number;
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
