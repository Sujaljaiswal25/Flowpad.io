import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { image, MALICIOUS_SRCS, rect, rects } from "../../fixtures/elements.js";
import { createFakeClient, createFakeStore, type FakeStore } from "../../fixtures/fakes.js";
import { createRoomManager } from "../../../src/rooms/room-manager.js";
import type { Room } from "../../../src/rooms/room.js";

const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const logger = pino({ level: "silent" });

let store: FakeStore;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-10-18T12:00:00Z") });
  store = createFakeStore();
  store.canvases.set(CANVAS, [rect("a")]);
});
afterEach(() => {
  vi.useRealTimers();
});

const manager = () => createRoomManager({ store, clock: systemClock, logger });

const storedIds = (canvasId = CANVAS) =>
  (store.canvases.get(canvasId) as { id: string }[]).map((element) => element.id);

async function joined(
  rooms: ReturnType<typeof manager>,
  client: ReturnType<typeof createFakeClient>,
) {
  const room = await rooms.join(client, CANVAS);
  if (!room) throw new Error("expected a room");
  return room as Room;
}

describe("room manager: joining", () => {
  it("loads the canvas once for concurrent first joins and sends room_state to each", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    const [roomA, roomB] = await Promise.all([rooms.join(alice, CANVAS), rooms.join(bob, CANVAS)]);
    expect(store.load).toHaveBeenCalledTimes(1);
    expect(roomA).toBe(roomB);
    for (const client of [alice, bob]) {
      const [state] = client.ofType("room_state");
      expect(state?.payload).toEqual({
        canvasId: CANVAS,
        role: "EDITOR",
        elements: [rect("a")],
        users: expect.arrayContaining([
          { userId: client.userId, name: client.userId, color: "#000000" },
        ]),
      });
    }
  });

  it("returns null for a missing canvas", async () => {
    const room = await manager().join(createFakeClient("alice"), "c000000000000000000000000");
    expect(room).toBeNull();
  });

  it("does not cache a failed load and never flushes it", async () => {
    const rooms = manager();
    store.load.mockRejectedValueOnce(new Error("db down"));
    await expect(rooms.join(createFakeClient("alice"), CANVAS)).rejects.toThrow("db down");
    expect(rooms.size()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(store.save).not.toHaveBeenCalled();
    expect(await rooms.join(createFakeClient("bob"), CANVAS)).not.toBeNull();
    expect(store.load).toHaveBeenCalledTimes(2);
  });

  it("drops invalid stored elements and keeps the valid ones", async () => {
    store.canvases.set(CANVAS, [rect("good"), { id: "bad" }, "junk", rect("x", { x: 1e12 })]);
    const alice = createFakeClient("alice");
    await manager().join(alice, CANVAS);
    expect(alice.ofType("room_state")[0]?.payload.elements).toEqual([rect("good")]);
  });

  it("drops stored images with a malicious src (task I.7)", async () => {
    const bad = MALICIOUS_SRCS.map((src, i) => image(`bad${i}`, src));
    store.canvases.set(CANVAS, [image("good"), ...bad]);
    const alice = createFakeClient("alice");
    await manager().join(alice, CANVAS);
    expect(alice.ofType("room_state")[0]?.payload.elements).toEqual([image("good")]);
  });
});

describe("room manager: updates", () => {
  it("broadcasts accepted elements to the others and corrects a stale sender", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    const room = await joined(rooms, alice);
    await rooms.join(bob, CANVAS);

    const newer = rect("a", { version: 2 });
    const stale = rect("a", { version: 1, versionNonce: 999 });
    expect(room.applyUpdate(alice, [newer, stale])).toEqual({ ok: true });
    expect(bob.ofType("elements_update")).toEqual([
      { type: "elements_update", payload: { from: "alice", elements: [newer] } },
    ]);
    // No echo of accepted changes; the stale one comes back from the server.
    expect(alice.ofType("elements_update")).toEqual([
      { type: "elements_update", payload: { from: "server", elements: [newer] } },
    ]);
  });

  it("refuses an update over the live cap without broadcasting or counting it", async () => {
    store.canvases.set(CANVAS, rects(5000));
    const rooms = manager();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    const room = await joined(rooms, alice);
    await rooms.join(bob, CANVAS);
    expect(room.applyUpdate(alice, [rect("one-too-many")])).toEqual({
      ok: false,
      code: "CANVAS_FULL",
    });
    expect(bob.ofType("elements_update")).toEqual([]);
    expect(room.applyUpdate(alice, [rect("e0", { version: 2 })])).toEqual({ ok: true });
    await vi.advanceTimersByTimeAsync(2000);
    expect(alice.ofType("saved")[0]?.payload.ack).toBe(1);
  });
});

describe("room manager: flushing", () => {
  it("saves 2 s after a change and sends saved with each connection's own ack", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    const room = await joined(rooms, alice);
    await rooms.join(bob, CANVAS);
    room.applyUpdate(alice, [rect("b")]);
    room.applyUpdate(alice, [rect("c")]);
    room.applyUpdate(bob, [rect("d")]);
    await vi.advanceTimersByTimeAsync(1999);
    expect(store.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(store.save).toHaveBeenCalledTimes(1);
    const [, saved, at] = store.save.mock.calls[0]!;
    expect(saved.map((element) => element.id)).toEqual(["a", "b", "c", "d"]);
    expect(at).toEqual(new Date());
    expect(alice.ofType("saved")).toEqual([
      { type: "saved", payload: { at: new Date().toISOString(), ack: 2 } },
    ]);
    expect(bob.ofType("saved")[0]?.payload.ack).toBe(1);
  });

  it("snapshots at flush start: a change during the flush waits for the next one", async () => {
    let release: () => void = () => undefined;
    store.save.mockImplementationOnce(async (canvasId, elements) => {
      await new Promise<void>((resolve) => (release = resolve));
      store.canvases.set(canvasId, structuredClone(elements));
      return "saved";
    });
    const rooms = manager();
    const alice = createFakeClient("alice");
    const room = await joined(rooms, alice);
    room.applyUpdate(alice, [rect("b")]);
    await vi.advanceTimersByTimeAsync(2000);
    room.applyUpdate(alice, [rect("late")]);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(storedIds()).toEqual(["a", "b"]);
    expect(alice.ofType("saved")[0]?.payload.ack).toBe(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(storedIds()).toEqual(["a", "b", "late"]);
    expect(alice.ofType("saved")[1]?.payload.ack).toBe(2);
  });

  it("prunes tombstones older than 30 days when saving", async () => {
    const old = Date.now() - 31 * 24 * 60 * 60 * 1000;
    store.canvases.set(CANVAS, [rect("a"), rect("gone", { isDeleted: true, updatedAt: old })]);
    const rooms = manager();
    const alice = createFakeClient("alice");
    const room = await joined(rooms, alice);
    room.applyUpdate(alice, [rect("b")]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(store.save.mock.calls[0]![1].map((element) => element.id)).toEqual(["a", "b"]);
  });

  it("closes the room's clients with 4404 and drops the room when the canvas is gone", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    const room = await joined(rooms, alice);
    store.canvases.delete(CANVAS);
    room.applyUpdate(alice, [rect("b")]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(alice.closed?.code).toBe(4404);
    expect(rooms.size()).toBe(0);
  });

  it("flushAll saves every dirty room and skips clean ones", async () => {
    const other = "cother0000000000000000000";
    store.canvases.set(other, []);
    const rooms = manager();
    const alice = createFakeClient("alice");
    const room = await joined(rooms, alice);
    await rooms.join(createFakeClient("bob"), other);
    room.applyUpdate(alice, [rect("b")]);
    await rooms.flushAll();
    expect(store.save).toHaveBeenCalledTimes(1);
    expect(store.save.mock.calls[0]![0]).toBe(CANVAS);
  });
});

describe("room manager: empty rooms", () => {
  it("flushes when the last client leaves and drops the room after 30 s", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    const room = await joined(rooms, alice);
    room.applyUpdate(alice, [rect("b")]);
    rooms.leave(alice);
    await vi.advanceTimersByTimeAsync(0);
    expect(store.save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(rooms.size()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(rooms.size()).toBe(0);
  });

  it("an EDITOR or OWNER leaving a dirty room that stays open flushes at once, not after 2 s", async () => {
    for (const role of ["EDITOR", "OWNER"] as const) {
      store.save.mockClear();
      const rooms = manager();
      const alice = createFakeClient(`alice-${role}`, role);
      const bob = createFakeClient("bob", "VIEWER");
      const room = await joined(rooms, alice);
      await rooms.join(bob, CANVAS);
      room.applyUpdate(alice, [rect(`by-${role}`)]);
      rooms.leave(alice);
      await vi.advanceTimersByTimeAsync(0);
      expect(store.save).toHaveBeenCalledTimes(1);
      expect(storedIds()).toContain(`by-${role}`);
      await vi.advanceTimersByTimeAsync(10_000); // Nothing left for the debounce.
      expect(store.save).toHaveBeenCalledTimes(1);
      rooms.dispose();
    }
  });

  it("a VIEWER leaving, or an editor leaving a clean room, waits for the normal debounce", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    const bob = createFakeClient("bob");
    const viewer = createFakeClient("vic", "VIEWER");
    const room = await joined(rooms, alice);
    await rooms.join(bob, CANVAS);
    await rooms.join(viewer, CANVAS);
    room.applyUpdate(alice, [rect("b")]);
    rooms.leave(viewer);
    await vi.advanceTimersByTimeAsync(1999);
    expect(store.save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(store.save).toHaveBeenCalledTimes(1);
    rooms.leave(bob); // Clean now: no extra save.
    await vi.advanceTimersByTimeAsync(0);
    expect(store.save).toHaveBeenCalledTimes(1);
  });

  it("a join within 30 s cancels the drop and reuses the room without a reload", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    await rooms.join(alice, CANVAS);
    rooms.leave(alice);
    await vi.advanceTimersByTimeAsync(20_000);
    await rooms.join(createFakeClient("bob"), CANVAS);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rooms.size()).toBe(1);
    expect(store.load).toHaveBeenCalledTimes(1);
  });

  it("keeps an empty room whose flush failed until it is saved", async () => {
    const rooms = manager();
    const alice = createFakeClient("alice");
    const room = await joined(rooms, alice);
    room.applyUpdate(alice, [rect("b")]);
    const realSave = store.save.getMockImplementation()!;
    store.save.mockRejectedValue(new Error("db down"));
    rooms.leave(alice);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(rooms.size()).toBe(1);
    store.save.mockImplementation(realSave);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(rooms.size()).toBe(0);
    expect(storedIds()).toEqual(["a", "b"]);
  });

  it("200 join/leave cycles leave nothing behind: no room, timer, load or client entry", async () => {
    const rooms = manager();
    const empty = { rooms: 0, loading: 0, dropTimers: 0, clients: 0, flushTimers: 0 };
    for (let i = 0; i < 200; i++) {
      const a = createFakeClient(`a${i}`);
      const b = createFakeClient(`b${i}`);
      const room = await joined(rooms, a);
      await rooms.join(b, CANVAS);
      room.applyUpdate(a, [rect(`e${i}`)]);
      expect(rooms.stats()).toMatchObject({ rooms: 1, clients: 2, dropTimers: 0 });
      rooms.leave(a);
      rooms.leave(b);
      expect(rooms.stats().dropTimers).toBe(1);
      if (i % 2 === 0) await vi.advanceTimersByTimeAsync(30_000); // dropped, or rejoined
    }
    await vi.advanceTimersByTimeAsync(30_000);
    expect(rooms.stats()).toEqual(empty);
    expect(vi.getTimerCount()).toBe(0);
    expect(storedIds()).toHaveLength(201);
  });
});
