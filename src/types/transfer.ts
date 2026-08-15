/**
 * QR Stream Frame Payload Protocol Interface
 * Each QR frame transmitted by the Sender contains this JSON structure.
 */
export interface QRFramePayload {
  /** Unique 8-character Transfer Session ID */
  sid: string;
  /** Original file name */
  fn: string;
  /** Total file size in bytes */
  size: number;
  /** Total number of chunks (N) */
  total: number;
  /** Current chunk sequence index (0 to N-1) */
  seq: number;
  /** Base64-encoded binary chunk payload (~500 bytes per frame) */
  data: string;
}

export type TransferMode = 'home' | 'send' | 'receive';

export interface FileMetadata {
  name: string;
  size: number;
  type: string;
  totalChunks: number;
  sessionId: string;
  estimatedCycleTimeSec: number;
}

export interface TransferProgress {
  receivedChunks: number;
  totalChunks: number;
  receivedBytes: number;
  totalBytes: number;
  percent: number;
  isComplete: boolean;
}
