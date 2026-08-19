/**
 * Direct Stream Payload Protocol
 *
 * FIRST chunk frame  (seq === 0): [sid, 0,   total, fn,   fps, data]
 * All other frames   (seq  >  0): [sid, seq, total, data]
 *
 * Omitting fn+fps from non-first frames saves ~20-50 bytes each.
 */
export type FirstChunkFrame = [string, 0, number, string, number, string];
export type DataChunkFrame  = [string, number, number, string];
export type DirectChunkFrame = FirstChunkFrame | DataChunkFrame;
export type CompactQRFrame   = DirectChunkFrame;

export interface LegacyQRFramePayload {
  sid?: string;
  fn?: string;
  size?: number;
  total?: number;
  seq: number;
  data: string;
}

export type ParsedPayload = {
  sid: string;
  seq: number;
  total: number;
  fn: string;   // empty string when not present (non-first frames)
  fps: number;  // 0 when not present
  data: string;
};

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
