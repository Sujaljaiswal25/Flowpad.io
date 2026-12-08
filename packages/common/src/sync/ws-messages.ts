import { z } from "zod";
import { roleSchema } from "../api/api-schemas.js";
import { canvasElementSchema, ELEMENT_LIMITS } from "../elements/element.js";

// WebSocket protocol, LLD 6. Every message is `{ type, payload }`, validated on both sides
// with these discriminated unions.

/** `maxPayload` of the WS server: larger frames close the connection. */
export const WS_MAX_PAYLOAD_BYTES = 512 * 1024;
export const WS_MAX_ELEMENTS_PER_MESSAGE = 200;
/** room_state.users: the server sends at most this many (the earliest joined). */
export const WS_MAX_ROOM_USERS = 200;
/**
 * cursor_move coordinates beyond this (scene units, either sign) are dropped by the server
 * silently (not a violation) and clamped by the client before drawing.
 */
export const CURSOR_COORD_LIMIT = 10_000_000;

export const isCursorInRange = (x: number, y: number) =>
  Math.abs(x) <= CURSOR_COORD_LIMIT && Math.abs(y) <= CURSOR_COORD_LIMIT;

/** Live (not deleted) elements per canvas. */
export const MAX_CANVAS_ELEMENTS = 5000;
/** Live elements plus tombstones per canvas; the oldest tombstones are pruned first. */
export const MAX_STORED_ELEMENTS = 10_000;
/** The serialized elements array of one canvas. */
export const MAX_CANVAS_BYTES = 20 * 1024 * 1024;
/** Tombstones older than this (by their client-set updatedAt) are pruned on save. */
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** Close codes (LLD 6.4). 1000-1013 are the standard ones the server uses. */
export const WS_CLOSE = {
  NORMAL: 1000,
  /** Server shutting down: reconnect. */
  GOING_AWAY: 1001,
  INTERNAL_ERROR: 1011,
  /** The client fell too far behind on broadcasts: reconnect and re-sync. */
  TRY_AGAIN_LATER: 1013,
  UNAUTHORIZED: 4401,
  FORBIDDEN: 4403,
  NOT_FOUND: 4404,
  JOIN_TIMEOUT: 4408,
  TOO_MANY_VIOLATIONS: 4429,
} as const;

export const WS_ERROR_CODES = [
  "VALIDATION_ERROR",
  "FORBIDDEN",
  "CANVAS_FULL",
  "RATE_LIMITED",
  "ALREADY_IN_ROOM",
  /** The owner removed this user (or they left): the socket closes with 4403 next. */
  "REMOVED",
  "NOT_IN_ROOM",
  "INTERNAL",
] as const;

export const wsErrorCodeSchema = z.enum(WS_ERROR_CODES);

export type WsErrorCode = z.infer<typeof wsErrorCodeSchema>;

const message = <T extends string, P extends z.ZodType>(type: T, payload: P) =>
  z.object({ type: z.literal(type), payload });

// ---- Client to server (LLD 6.3) ----

export const clientMessageSchema = z.discriminatedUnion("type", [
  message("join_room", z.object({ canvasId: z.string().min(1).max(ELEMENT_LIMITS.maxIdLength) })),
  message("leave_room", z.object({})),
  message(
    "elements_update",
    z.object({ elements: z.array(canvasElementSchema).max(WS_MAX_ELEMENTS_PER_MESSAGE) }),
  ),
  // Scene coordinates; zod numbers are always finite. `laser`: the laser pointer is down
  // (PRD COL-11), so the others draw a fading trail along these points; absent is false.
  message("cursor_move", z.object({ x: z.number(), y: z.number(), laser: z.boolean().optional() })),
  /** The pointer left the canvas (or the window lost focus): the others hide the cursor. */
  message("cursor_leave", z.object({})),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

// ---- Server to client (LLD 6.4) ----

export const roomUserSchema = z.object({ userId: z.string(), name: z.string(), color: z.string() });

export type RoomUser = z.infer<typeof roomUserSchema>;

export const serverMessageSchema = z.discriminatedUnion("type", [
  message(
    "room_state",
    z.object({
      canvasId: z.string(),
      role: roleSchema,
      elements: z.array(canvasElementSchema),
      users: z.array(roomUserSchema).max(WS_MAX_ROOM_USERS),
    }),
  ),
  /** `from` is a user id, or "server" when it corrects a stale sender. */
  message(
    "elements_update",
    z.object({ from: z.string(), elements: z.array(canvasElementSchema) }),
  ),
  /** `laser` is present (true) only while that user's laser pointer is down. */
  message(
    "cursor_update",
    z.object({
      userId: z.string(),
      x: z.number(),
      y: z.number(),
      laser: z.boolean().optional(),
    }),
  ),
  message("cursor_left", z.object({ userId: z.string() })),
  message("user_joined", roomUserSchema),
  message("user_left", z.object({ userId: z.string() })),
  /**
   * After a save. `ack` counts this connection's elements_update messages applied before the
   * flush began; dropped messages (errors) never count.
   */
  message("saved", z.object({ at: z.iso.datetime(), ack: z.number().int().min(0) })),
  message("role_changed", z.object({ role: roleSchema })),
  message("error", z.object({ code: wsErrorCodeSchema, message: z.string() })),
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;

export type ParsedClientMessage =
  { success: true; message: ClientMessage } | { success: false; error: string };

/** JSON text to a client message. The error never quotes the input. */
export function parseClientMessage(text: string): ParsedClientMessage {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { success: false, error: "Message must be valid JSON." };
  }
  const result = clientMessageSchema.safeParse(data);
  if (result.success) return { success: true, message: result.data };
  const issue = result.error.issues[0];
  const path = issue?.path.map(String).join(".") ?? "";
  return { success: false, error: `Invalid message${path ? ` at ${path}` : ""}.` };
}
