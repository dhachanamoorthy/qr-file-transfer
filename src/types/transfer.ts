/**
 * Compact Array Payload Protocol Types
 * 
 * Data Frame (seq >= 0): [sid, seq, data]
 * Meta Frame (seq = -1): [sid, -1, fn, size, total]
 */
export type CompactDataFrame = [string, number, string];
export type CompactMetaFrame = [string, -1, string, number, number];
export type CompactQRFrame = CompactDataFrame | CompactMetaFrame;

/** Legacy JSON Payload Structure (Fallback compatibility) */
export interface LegacyQRFramePayload {
  sid: string;
  fn?: string;
  size?: number;
  total?: number;
  seq: number;
  data?: string;
}

export type ParsedPayload =
  | { type: 'meta'; sid: string; fn: string; size: number; total: number }
  | { type: 'data'; sid: string; seq: number; data: string };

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
