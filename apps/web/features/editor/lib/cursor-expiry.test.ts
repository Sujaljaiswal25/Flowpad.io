import { CURSOR_COORD_LIMIT } from "@repo/common";
import { describe, expect, it } from "vitest";
import type { RemoteCursor, RemoteCursors } from "@/shared/sync/sync-adapter";
import { clampCursorPoint, CURSOR_FADE_MS, CURSOR_STALE_MS, sweepCursors } from "./cursor-expiry";

const T0 = 1_000_000;
const cursor = (lastSeen: number, extra: Partial<RemoteCursor> = {}): RemoteCursor => ({
  x: 1,
  y: 2,
  lastSeen,
  stale: false,
  ...extra,
});

describe("sweepCursors", () => {
  it("keeps the same map while every cursor is fresh (nothing re-renders)", () => {
    const cursors: RemoteCursors = new Map([["a", cursor(T0)]]);
    expect(sweepCursors(cursors, T0 + CURSOR_STALE_MS - 1)).toBe(cursors);
  });

  it("marks a cursor stale after 10 s without an update (it fades out)", () => {
    expect(CURSOR_STALE_MS).toBe(10_000);
    const cursors: RemoteCursors = new Map([
      ["a", cursor(T0)],
      ["b", cursor(T0 + 5000)],
    ]);
    const swept = sweepCursors(cursors, T0 + CURSOR_STALE_MS);
    expect(swept).not.toBe(cursors);
    expect(swept.get("a")?.stale).toBe(true);
    expect(swept.get("b")).toBe(cursors.get("b"));
  });

  it("keeps the same map when the stale ones are already marked", () => {
    const cursors: RemoteCursors = new Map([["a", cursor(T0, { stale: true })]]);
    expect(sweepCursors(cursors, T0 + CURSOR_STALE_MS + 1)).toBe(cursors);
  });

  it("removes a cursor once it has faded out", () => {
    const cursors: RemoteCursors = new Map([
      ["a", cursor(T0, { stale: true })],
      ["b", cursor(T0 + 9000)],
    ]);
    const swept = sweepCursors(cursors, T0 + CURSOR_STALE_MS + CURSOR_FADE_MS);
    expect([...swept.keys()]).toEqual(["b"]);
  });

  it("removes a long-silent cursor in one sweep, even if it was never marked stale", () => {
    const cursors: RemoteCursors = new Map([["a", cursor(T0)]]);
    expect(sweepCursors(cursors, T0 + 60_000).size).toBe(0);
  });

  it("an update after the stale mark makes the cursor fresh again", () => {
    // The update replaces the entry with stale: false and a new lastSeen.
    const cursors: RemoteCursors = new Map([["a", cursor(T0 + CURSOR_STALE_MS)]]);
    expect(sweepCursors(cursors, T0 + CURSOR_STALE_MS + 100)).toBe(cursors);
  });
});

describe("clampCursorPoint", () => {
  it("keeps points in range", () => {
    expect(clampCursorPoint({ x: -5, y: 1e6 })).toEqual({ x: -5, y: 1e6 });
  });

  it("clamps far-away points to +-CURSOR_COORD_LIMIT", () => {
    expect(clampCursorPoint({ x: 1e12, y: -1e12 })).toEqual({
      x: CURSOR_COORD_LIMIT,
      y: -CURSOR_COORD_LIMIT,
    });
  });

  it("turns a non-finite value into 0", () => {
    expect(clampCursorPoint({ x: Number.NaN, y: Infinity })).toEqual({ x: 0, y: 0 });
  });
});
