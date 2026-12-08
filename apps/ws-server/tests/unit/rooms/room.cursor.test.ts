import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { createFakeClient, createFakeStore, type FakeStore } from "../../fixtures/fakes.js";
import { createRoom } from "../../../src/rooms/room.js";

const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const logger = pino({ level: "silent" });

let store: FakeStore;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-10-18T12:00:00Z") });
  store = createFakeStore();
  store.canvases.set(CANVAS, []);
});
afterEach(() => {
  vi.useRealTimers();
});

const room = () =>
  createRoom({
    canvasId: CANVAS,
    elements: [],
    store,
    clock: systemClock,
    logger,
    onMissing: () => undefined,
  });

describe("room cursors", () => {
  it("sends cursor_update to the other users only, never back to the sender", () => {
    const r = room();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    const carol = createFakeClient("carol", "VIEWER");
    for (const client of [alice, bob, carol]) r.addClient(client);
    r.broadcastCursor(alice, 10, -20.5);
    const expected = { type: "cursor_update", payload: { userId: "alice", x: 10, y: -20.5 } };
    expect(bob.sendBroadcast).toHaveBeenCalledWith(expected);
    expect(carol.sendBroadcast).toHaveBeenCalledWith(expected);
    expect(alice.ofType("cursor_update")).toEqual([]);
  });

  it("does not send to the sender's own other connections (two tabs of one user)", () => {
    const r = room();
    const tab1 = createFakeClient("alice");
    const tab2 = createFakeClient("alice");
    const bob = createFakeClient("bob");
    for (const client of [tab1, tab2, bob]) r.addClient(client);
    r.broadcastCursor(tab1, 1, 2);
    expect(tab2.ofType("cursor_update")).toEqual([]);
    expect(bob.ofType("cursor_update")).toHaveLength(1);
  });

  it("lets a viewer's cursor through", () => {
    const r = room();
    const viewer = createFakeClient("vera", "VIEWER");
    const editor = createFakeClient("eddie");
    r.addClient(viewer);
    r.addClient(editor);
    r.broadcastCursor(viewer, 3, 4);
    expect(editor.ofType("cursor_update").map((m) => m.payload)).toEqual([
      { userId: "vera", x: 3, y: 4 },
    ]);
  });

  it("relays the laser flag only while the laser is down (PRD COL-11)", () => {
    const r = room();
    const alice = createFakeClient("alice");
    const viewer = createFakeClient("vera", "VIEWER");
    r.addClient(alice);
    r.addClient(viewer);
    r.broadcastCursor(viewer, 1, 2, true);
    r.broadcastCursor(viewer, 3, 4, false);
    r.broadcastCursor(viewer, 5, 6);
    expect(alice.ofType("cursor_update").map((m) => m.payload)).toEqual([
      { userId: "vera", x: 1, y: 2, laser: true },
      { userId: "vera", x: 3, y: 4 },
      { userId: "vera", x: 5, y: 6 },
    ]);
  });

  it("drops an out-of-range laser point like any cursor", () => {
    const r = room();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    r.addClient(alice);
    r.addClient(bob);
    r.broadcastCursor(alice, 10_000_001, 0, true);
    expect(bob.ofType("cursor_update")).toEqual([]);
  });

  it("broadcasts nothing when no one else is in the room", () => {
    const r = room();
    const tab1 = createFakeClient("alice");
    const tab2 = createFakeClient("alice");
    r.addClient(tab1);
    r.addClient(tab2);
    r.broadcastCursor(tab1, 1, 2);
    r.cursorLeft(tab1);
    expect(tab1.sendBroadcast).not.toHaveBeenCalled();
    expect(tab2.sendBroadcast).not.toHaveBeenCalled();
  });

  it("ignores a client that is not in the room", () => {
    const r = room();
    const bob = createFakeClient("bob");
    r.addClient(bob);
    r.broadcastCursor(createFakeClient("stranger"), 1, 2);
    expect(bob.sendBroadcast).not.toHaveBeenCalled();
  });

  it("drops coordinates beyond about +-10 million silently", () => {
    const r = room();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    r.addClient(alice);
    r.addClient(bob);
    r.broadcastCursor(alice, 10_000_001, 0);
    r.broadcastCursor(alice, 0, -1e12);
    expect(bob.ofType("cursor_update")).toEqual([]);
    expect(alice.sent.filter((m) => m.type === "error")).toEqual([]);
  });

  it("sends cursor_left to the others on cursor_leave", () => {
    const r = room();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    r.addClient(alice);
    r.addClient(bob);
    r.cursorLeft(alice);
    expect(bob.ofType("cursor_left").map((m) => m.payload)).toEqual([{ userId: "alice" }]);
    expect(alice.ofType("cursor_left")).toEqual([]);
  });

  it("sends cursor_left when one of a user's tabs closes (user_left covers the last one)", () => {
    const r = room();
    const tab1 = createFakeClient("alice");
    const tab2 = createFakeClient("alice");
    const bob = createFakeClient("bob");
    for (const client of [tab1, tab2, bob]) r.addClient(client);
    r.removeClient(tab1);
    expect(bob.ofType("cursor_left")).toHaveLength(1);
    expect(bob.ofType("user_left")).toEqual([]);
    r.removeClient(tab2);
    expect(bob.ofType("cursor_left")).toHaveLength(1);
    expect(bob.ofType("user_left")).toHaveLength(1);
  });

  it("never marks the room dirty or saves anything", async () => {
    const r = room();
    const alice = createFakeClient("alice");
    r.addClient(alice);
    r.addClient(createFakeClient("bob"));
    for (let i = 0; i < 50; i++) r.broadcastCursor(alice, i, i);
    r.cursorLeft(alice);
    expect(r.isDirty()).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.save).not.toHaveBeenCalled();
  });
});
