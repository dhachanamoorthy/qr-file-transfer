/**
 * Wire Protocol v2 — Alphanumeric QR Mode
 *
 * Encoding: Base45 (RFC 9285). All 45 Base45 chars are in QR alphanumeric set.
 * This causes qrcode library to auto-select alphanumeric mode, which holds
 * ~40% more data than byte mode for the same QR version.
 *
 * Wire format (colon-delimited, all chars alphanumeric-safe):
 *   First frame (seq=0): SID:0:TOTAL:FPS:SAFENAME:B45DATA
 *   Data frames (seq>0): SID:SEQ:TOTAL:B45DATA
 *
 * SID      = 6 chars, uppercase alphanumeric (never contains ':')
 * SEQ,TOTAL,FPS = decimal digits
 * SAFENAME = uppercase, [A-Z0-9.-] only (no ':')
 * B45DATA  = Base45 (may contain ':') – always last, rejoin splits
 */

export type FirstChunkFrame = readonly [sid: string, seq: 0,      total: number, fn: string, fps: number, b45: string];
export type DataChunkFrame  = readonly [sid: string, seq: number, total: number, b45: string];
export type DirectChunkFrame = FirstChunkFrame | DataChunkFrame;
export type CompactQRFrame   = DirectChunkFrame;

/** @deprecated only used for fallback JSON parsing */
export interface LegacyQRFramePayload {
  sid?: string; fn?: string; size?: number; total?: number; seq: number; data: string;
}

export type ParsedPayload = {
  sid:      string;
  seq:      number;
  total:    number;
  fn:       string;   // '' on compact frames
  fps:      number;   // 0 on compact frames
  data:     string;   // raw encoded string (Base45 or legacy Base64)
  encoding: 'base45' | 'base64';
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
  totalChunks:    number;
  receivedBytes:  number;
  totalBytes:     number;
  percent:        number;
  isComplete:     boolean;
}
