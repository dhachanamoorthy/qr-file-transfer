/**
 * Direct Stream Payload Protocol Type
 * 
 * Each chunk frame contains: [sid, seq, total, data]
 * Zero separate meta-scan step needed!
 */
export type DirectChunkFrame = [string, number, number, string];
export type CompactQRFrame = DirectChunkFrame;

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
