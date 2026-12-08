import { describe, expect, it } from "vitest";
import {
  clientMessageSchema,
  parseClientMessage,
  serverMessageSchema,
  WS_CLOSE,
  WS_MAX_ELEMENTS_PER_MESSAGE,
  WS_MAX_ROOM_USERS,
  CURSOR_COORD_LIMIT,
  isCursorInRange,
} from "./ws-messages.js";

const element = {
  type: "rectangle",
  id: "el-1",
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  angle: 0,
  strokeColor: "#1e1e1e",
  fillColor: "transparent",
  strokeWidth: 2,
  strokeStyle: "solid",
  opacity: 100,
  roundness: null,
  groupIds: [],
  zIndex: 1,
  locked: false,
  version: 1,
  versionNonce: 5,
  isDeleted: false,
  updatedAt: 1760000000000,
};
const CANVAS_ID = "cmb1x2y3z0000abcd1234efgh";
const elements = (n: number) => Array.from({ length: n }, (_, i) => ({ ...element, id: `e${i}` }));

describe("clientMessageSchema", () => {
  it("accepts every client message (LLD 6.3)", () => {
    const messages = [
      { type: "join_room", payload: { canvasId: CANVAS_ID } },
      { type: "leave_room", payload: {} },
      { type: "elements_update", payload: { elements: [element] } },
      { type: "cursor_move", payload: { x: -12.5, y: 40 } },
      { type: "cursor_leave", payload: {} },
    ];
    for (const message of messages) {
      expect(clientMessageSchema.safeParse(message).success, message.type).toBe(true);
    }
  });

  it("rejects unknown types, server-only types and missing payloads", () => {
    for (const message of [
      { type: "nope", payload: {} },
      { type: "saved", payload: { at: "2026-10-18T10:00:00.000Z", ack: 1 } },
      { type: "join_room" },
      { type: "join_room", payload: { canvasId: "" } },
    ]) {
      expect(clientMessageSchema.safeParse(message).success).toBe(false);
    }
  });

  it("allows at most 200 elements per elements_update, each a valid element", () => {
    const update = (list: unknown[]) => ({ type: "elements_update", payload: { elements: list } });
    expect(
      clientMessageSchema.safeParse(update(elements(WS_MAX_ELEMENTS_PER_MESSAGE))).success,
    ).toBe(true);
    expect(
      clientMessageSchema.safeParse(update(elements(WS_MAX_ELEMENTS_PER_MESSAGE + 1))).success,
    ).toBe(false);
    expect(clientMessageSchema.safeParse(update([{ ...element, version: "1" }])).success).toBe(
      false,
    );
    expect(clientMessageSchema.safeParse(update([{ ...element, x: 1e9 }])).success).toBe(false);
  });

  it("requires finite cursor numbers", () => {
    for (const [x, y] of [
      [Infinity, 0],
      [0, -Infinity],
      [NaN, 0],
      ["1", 2],
    ]) {
      const message = { type: "cursor_move", payload: { x, y } };
      expect(clientMessageSchema.safeParse(message).success, `${x},${y}`).toBe(false);
    }
  });
});

describe("serverMessageSchema", () => {
  it("accepts every server message (LLD 6.4)", () => {
    const user = { userId: "u1", name: "Ada", color: "#e8590c" };
    const messages = [
      {
        type: "room_state",
        payload: { canvasId: CANVAS_ID, role: "EDITOR", elements: [element], users: [user] },
      },
      { type: "elements_update", payload: { from: "server", elements: [element] } },
      { type: "cursor_update", payload: { userId: "u1", x: 1, y: 2 } },
      { type: "user_joined", payload: user },
      { type: "user_left", payload: { userId: "u1" } },
      { type: "cursor_left", payload: { userId: "u1" } },
      { type: "saved", payload: { at: "2026-10-18T10:00:00.000Z", ack: 3 } },
      { type: "role_changed", payload: { role: "VIEWER" } },
      { type: "error", payload: { code: "CANVAS_FULL", message: "Full" } },
    ];
    for (const message of messages) {
      expect(serverMessageSchema.safeParse(message).success, message.type).toBe(true);
    }
  });

  it("caps room_state.users at WS_MAX_ROOM_USERS", () => {
    const users = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ userId: `u${i}`, name: `U${i}`, color: "#495057" }));
    const roomState = (n: number) => ({
      type: "room_state",
      payload: { canvasId: CANVAS_ID, role: "EDITOR", elements: [], users: users(n) },
    });
    expect(WS_MAX_ROOM_USERS).toBe(200);
    expect(serverMessageSchema.safeParse(roomState(WS_MAX_ROOM_USERS)).success).toBe(true);
    expect(serverMessageSchema.safeParse(roomState(WS_MAX_ROOM_USERS + 1)).success).toBe(false);
  });

  it("rejects a bad ack, role or error code", () => {
    for (const message of [
      { type: "saved", payload: { at: "2026-10-18T10:00:00.000Z", ack: -1 } },
      { type: "saved", payload: { at: "yesterday", ack: 0 } },
      { type: "role_changed", payload: { role: "ADMIN" } },
      { type: "cursor_left", payload: {} },
      { type: "error", payload: { code: "TEAPOT", message: "x" } },
    ]) {
      expect(serverMessageSchema.safeParse(message).success, message.type).toBe(false);
    }
  });
});

describe("parseClientMessage", () => {
  it("parses JSON text into a client message", () => {
    const result = parseClientMessage(JSON.stringify({ type: "leave_room", payload: {} }));
    expect(result).toEqual({ success: true, message: { type: "leave_room", payload: {} } });
  });

  it("reports invalid JSON and invalid shapes without echoing the input", () => {
    const bad = parseClientMessage("{nope secret-ish");
    expect(bad).toEqual({ success: false, error: "Message must be valid JSON." });
    const shape = parseClientMessage(
      JSON.stringify({ type: "join_room", payload: { x: "secret" } }),
    );
    expect(shape.success).toBe(false);
    if (!shape.success) expect(shape.error).not.toContain("secret");
  });
});

describe("WS_CLOSE", () => {
  it("matches the close codes in LLD 6.4", () => {
    expect(WS_CLOSE).toEqual({
      NORMAL: 1000,
      GOING_AWAY: 1001,
      INTERNAL_ERROR: 1011,
      TRY_AGAIN_LATER: 1013,
      UNAUTHORIZED: 4401,
      FORBIDDEN: 4403,
      NOT_FOUND: 4404,
      JOIN_TIMEOUT: 4408,
      TOO_MANY_VIOLATIONS: 4429,
    });
  });
});

describe("cursor messages", () => {
  it("accepts any finite cursor_move (the range is checked by the server, not the schema)", () => {
    const message = { type: "cursor_move", payload: { x: 1e12, y: -1e12 } };
    expect(clientMessageSchema.safeParse(message).success).toBe(true);
  });

  it("cursor_leave carries an empty payload", () => {
    expect(clientMessageSchema.safeParse({ type: "cursor_leave" }).success).toBe(false);
    expect(parseClientMessage('{"type":"cursor_leave","payload":{}}')).toEqual({
      success: true,
      message: { type: "cursor_leave", payload: {} },
    });
  });

  it("cursor_move may carry the laser flag (PRD COL-11); without it the pointer is plain", () => {
    for (const laser of [true, false]) {
      const message = { type: "cursor_move", payload: { x: 1, y: 2, laser } };
      expect(parseClientMessage(JSON.stringify(message))).toEqual({ success: true, message });
    }
    const plain = parseClientMessage('{"type":"cursor_move","payload":{"x":1,"y":2}}');
    expect(plain).toEqual({
      success: true,
      message: { type: "cursor_move", payload: { x: 1, y: 2 } },
    });
  });

  it("rejects a laser flag that is not a boolean", () => {
    for (const laser of ["true", 1, null]) {
      const message = { type: "cursor_move", payload: { x: 1, y: 2, laser } };
      expect(clientMessageSchema.safeParse(message).success).toBe(false);
    }
  });

  it("cursor_update relays the laser flag to the others", () => {
    const update = { type: "cursor_update", payload: { userId: "u1", x: 1, y: 2, laser: true } };
    expect(serverMessageSchema.parse(update)).toEqual(update);
    const bad = { type: "cursor_update", payload: { userId: "u1", x: 1, y: 2, laser: "yes" } };
    expect(serverMessageSchema.safeParse(bad).success).toBe(false);
  });

  it("isCursorInRange keeps about +-10 million scene units", () => {
    expect(CURSOR_COORD_LIMIT).toBe(10_000_000);
    expect(isCursorInRange(0, 0)).toBe(true);
    expect(isCursorInRange(CURSOR_COORD_LIMIT, -CURSOR_COORD_LIMIT)).toBe(true);
    expect(isCursorInRange(CURSOR_COORD_LIMIT + 1, 0)).toBe(false);
    expect(isCursorInRange(0, -CURSOR_COORD_LIMIT - 1)).toBe(false);
    expect(isCursorInRange(Number.NaN, 0)).toBe(false);
  });
});
