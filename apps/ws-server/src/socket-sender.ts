import { MAX_CANVAS_BYTES, WS_CLOSE, type ServerMessage } from "@repo/common";
import type { Logger } from "pino";

/**
 * A client whose unsent data passes this is too far behind: it is closed instead of being
 * sent more. Above MAX_CANVAS_BYTES so a joiner's full room_state alone never trips it.
 */
export const MAX_BUFFERED_BYTES = MAX_CANVAS_BYTES + 4 * 1024 * 1024;

const OPEN = 1;

/** The part of a ws WebSocket the sender needs (tests pass a fake). */
export type SendableSocket = {
  readonly readyState: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code: number, reason: string): void;
};

export function createSocketSender(
  socket: SendableSocket,
  logger: Logger,
  maxBufferedBytes = MAX_BUFFERED_BYTES,
) {
  const close = (code: number, reason: string) => {
    if (socket.readyState === OPEN) socket.close(code, reason);
  };
  const send = (message: ServerMessage) => {
    if (socket.readyState === OPEN) socket.send(JSON.stringify(message));
  };
  return {
    send,
    close,
    /** Checks bufferedAmount first: a slow client is closed (it reconnects and re-syncs). */
    sendBroadcast(message: ServerMessage) {
      if (socket.readyState !== OPEN) return;
      if (socket.bufferedAmount > maxBufferedBytes) {
        logger.warn(
          { bufferedAmount: socket.bufferedAmount },
          "Closing a client that is too far behind",
        );
        close(WS_CLOSE.TRY_AGAIN_LATER, "Too far behind; reconnect.");
        return;
      }
      send(message);
    },
  };
}
