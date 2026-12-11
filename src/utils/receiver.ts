import { FountainDecoder } from './fountain.ts';
import { decodeFrame, type Frame } from './protocol.ts';

export interface Session {
  id: number;
  decoder: FountainDecoder;
  startedAt: number;
}

/**
 * Feed the bytes of one scanned QR code into the current session. A frame from a
 * different transfer replaces the session. Returns the same session otherwise,
 * or null if there is still none.
 */
export function acceptFrame(session: Session | null, bytes: Uint8Array, now: number): Session | null {
  const frame = decodeFrame(bytes);
  return frame ? acceptDecoded(session, frame, now) : session;
}

/** Same as acceptFrame for a frame that a transport has already decoded. */
export function acceptDecoded(session: Session | null, frame: Frame, now: number): Session | null {
  const { sessionId, payloadLength, symbolSize, block, esi, symbol } = frame;
  if (
    !session ||
    session.id !== sessionId ||
    session.decoder.payloadLength !== payloadLength ||
    session.decoder.symbolSize !== symbolSize
  ) {
    session = {
      id: sessionId,
      decoder: new FountainDecoder(payloadLength, symbolSize, sessionId),
      startedAt: now,
    };
  }

  session.decoder.add(block, esi, symbol);
  return session;
}
