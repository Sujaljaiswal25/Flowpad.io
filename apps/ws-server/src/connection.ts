import {
  colorForUser,
  hasRole,
  parseClientMessage,
  WS_CLOSE,
  type ClientMessage,
  type Role,
  type WsErrorCode,
} from "@repo/common";
import type { Logger } from "pino";
import type { RawData, WebSocket } from "ws";
import type { Clock, TimerHandle } from "./clock.js";
import { createTokenBucket, createViolationTracker } from "./limits/rate-limiter.js";
import { errorForLog } from "./logger.js";
import type { RoomManager } from "./rooms/room-manager.js";
import type { Room, RoomClient } from "./rooms/room.js";
import { createSocketSender } from "./socket-sender.js";
import type { RoomStore } from "./store/types.js";

/** LLD 6.7: elements_update bucket (burst 50, 30/s), cursors (30/s, dropped silently). */
const UPDATE_BUCKET = { capacity: 50, refillPerSecond: 30 };

export type ConnectionTimings = {
  /** The client must send join_room within this (LLD 6.1). */
  joinTimeoutMs: number;
  /** The elements_update bucket (the convergence harness makes it tiny). */
  updateBucket: { capacity: number; refillPerSecond: number };
};

export const DEFAULT_CONNECTION_TIMINGS: ConnectionTimings = {
  joinTimeoutMs: 10_000,
  updateBucket: UPDATE_BUCKET,
};
const CURSOR_BUCKET = { capacity: 30, refillPerSecond: 30 };
const VIOLATIONS = { limit: 3, windowMs: 10_000 };

type ConnectionDeps = {
  socket: WebSocket;
  userId: string;
  rooms: RoomManager;
  store: RoomStore;
  clock: Clock;
  logger: Logger;
  timings: ConnectionTimings;
};

type State = "waiting" | "joining" | "joined" | "closed";

function toText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString("utf8");
  return data.toString("utf8");
}

/**
 * One authenticated socket. Messages are handled one at a time, in order (a join finishes
 * before the next message is looked at). Rate limits apply on arrival, before queueing.
 */
export function handleConnection({
  socket,
  userId,
  rooms,
  store,
  clock,
  logger,
  timings,
}: ConnectionDeps) {
  const log = logger.child({ userId });
  const sender = createSocketSender(socket, log);
  const updates = createTokenBucket({ ...timings.updateBucket, clock });
  const cursors = createTokenBucket({ ...CURSOR_BUCKET, clock });
  const violations = createViolationTracker({ ...VIOLATIONS, clock });

  let state: State = "waiting";
  let room: Room | null = null;
  let queue: Promise<void> = Promise.resolve();
  // A function, so TypeScript does not narrow `state` across the awaits in join().
  const isClosed = () => state === "closed";

  const client: RoomClient & { role: Role; name: string } = {
    userId,
    name: "",
    color: colorForUser(userId),
    role: "VIEWER",
    setRole: (role) => {
      if (state !== "closed") client.role = role;
    },
    send: sender.send,
    sendBroadcast: sender.sendBroadcast,
    close: (code, reason) => close(code, reason),
  };

  /** Queued messages are ignored from here on; the socket's close event leaves the room. */
  function close(code: number, reason: string) {
    if (state === "closed") return;
    state = "closed";
    sender.close(code, reason);
  }

  const sendError = (code: WsErrorCode, message: string) =>
    sender.send({ type: "error", payload: { code, message } });

  function violation() {
    if (violations.record())
      close(WS_CLOSE.TOO_MANY_VIOLATIONS, "Too many invalid or excess messages.");
  }

  const joinTimer: TimerHandle = clock.setTimeout(() => {
    if (state === "waiting" || state === "joining")
      close(WS_CLOSE.JOIN_TIMEOUT, "No join_room in time.");
  }, timings.joinTimeoutMs);

  async function join(canvasId: string) {
    if (state !== "waiting") {
      sendError("ALREADY_IN_ROOM", "This connection is already in a room.");
      return;
    }
    state = "joining";
    // Missing canvas and non-member get the same answer after the same query, so canvas
    // ids cannot be probed (the membership row is gone when the canvas is).
    const membership = await store.getMembership(userId, canvasId);
    if (isClosed()) return;
    if (!membership) {
      close(WS_CLOSE.NOT_FOUND, "Canvas not found.");
      return;
    }
    client.role = membership.role;
    client.name = membership.name;
    let joined: Room | null;
    try {
      joined = await rooms.join(client, canvasId);
    } catch (error) {
      log.error({ err: errorForLog(error), canvasId }, "Room load failed");
      sendError("INTERNAL", "Could not open the canvas. Try again.");
      close(WS_CLOSE.INTERNAL_ERROR, "Internal error.");
      return;
    }
    if (isClosed()) {
      // Closed while the room was loading.
      rooms.leave(client);
      return;
    }
    if (!joined) {
      close(WS_CLOSE.NOT_FOUND, "Canvas not found.");
      return;
    }
    room = joined;
    state = "joined";
    clock.clearTimeout(joinTimer);
    log.info({ canvasId, role: client.role }, "Joined room");
  }

  async function handle(message: ClientMessage) {
    if (state === "closed") return;
    switch (message.type) {
      case "join_room":
        return join(message.payload.canvasId);
      case "leave_room":
        close(WS_CLOSE.NORMAL, "Left the room.");
        return;
      case "elements_update": {
        if (state !== "joined" || !room) {
          sendError("NOT_IN_ROOM", "Send join_room first.");
          return;
        }
        // The role when the message is handled: a role change applies to every later message.
        // A refused edit is a violation (a viewer flooding edits gets 4429).
        if (!hasRole(client.role, "EDITOR")) {
          sendError("FORBIDDEN", "Viewers cannot edit.");
          violation();
          return;
        }
        const result = room.applyUpdate(client, message.payload.elements);
        if (!result.ok) sendError("CANVAS_FULL", "This canvas is full.");
        return;
      }
      // Cursors are allowed for viewers and are ignored silently before the join.
      case "cursor_move": {
        const { x, y, laser } = message.payload;
        if (state === "joined" && room) room.broadcastCursor(client, x, y, laser === true);
        return;
      }
      case "cursor_leave":
        if (state === "joined" && room) room.cursorLeft(client);
        return;
    }
  }

  socket.on("message", (data, isBinary) => {
    if (state === "closed") return;
    const parsed = isBinary
      ? ({ success: false, error: "Messages must be JSON text." } as const)
      : parseClientMessage(toText(data));
    if (!parsed.success) {
      sendError("VALIDATION_ERROR", parsed.error);
      violation();
      return;
    }
    const { message } = parsed;
    // cursor_move and cursor_leave share the cursor bucket; over it they are dropped silently.
    const isCursor = message.type === "cursor_move" || message.type === "cursor_leave";
    if (isCursor && !cursors.take()) return;
    if (message.type === "elements_update" && !updates.take()) {
      sendError("RATE_LIMITED", "Too many updates. Slow down.");
      violation();
      return;
    }
    queue = queue
      .then(() => handle(message))
      .catch((error: unknown) => {
        log.error({ err: errorForLog(error) }, "Message handling failed");
      });
  });

  socket.on("close", (code) => {
    state = "closed";
    clock.clearTimeout(joinTimer);
    rooms.leave(client);
    log.info({ code }, "Disconnected");
  });

  socket.on("error", (error) => {
    log.warn({ err: errorForLog(error) }, "Socket error");
  });
}
