import { WS_CLOSE } from "@repo/common";
import { pino } from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { rect } from "../../fixtures/elements.js";
import { createFakeClient, createFakeStore, type FakeStore } from "../../fixtures/fakes.js";
import { createRoomManager, MEMBERSHIP_RECHECK_MS } from "../../../src/rooms/room-manager.js";

// Members management on the WS side (task 4.5): removal, deleted canvases and the
// periodic membership re-check.

const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const logger = pino({ level: "silent" });

let store: FakeStore;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-10-20T12:00:00Z") });
  store = createFakeStore();
  store.canvases.set(CANVAS, [rect("a")]);
});
afterEach(() => {
  vi.useRealTimers();
});

const manager = () => createRoomManager({ store, clock: systemClock, logger });

describe("removeUser", () => {
  it("sends error REMOVED, then closes every connection of that user with 4403", async () => {
    const rooms = manager();
    const tab1 = createFakeClient("eddie", "EDITOR");
    const tab2 = createFakeClient("eddie", "EDITOR");
    const other = createFakeClient("olga", "EDITOR");
    for (const c of [tab1, tab2, other]) await rooms.join(c, CANVAS);

    expect(rooms.removeUser(CANVAS, "eddie")).toBe(2);
    for (const tab of [tab1, tab2]) {
      expect(tab.ofType("error").map((m) => m.payload.code)).toEqual(["REMOVED"]);
      expect(tab.closed?.code).toBe(WS_CLOSE.FORBIDDEN);
      // The error goes out before the close.
      expect(tab.send.mock.invocationCallOrder.at(-1)!).toBeLessThan(
        tab.close.mock.invocationCallOrder[0]!,
      );
    }
    expect(other.closed).toBeUndefined();
    rooms.dispose();
  });

  it("is 0 for a user or canvas not in memory", async () => {
    const rooms = manager();
    await rooms.join(createFakeClient("olga"), CANVAS);
    expect(rooms.removeUser(CANVAS, "nobody")).toBe(0);
    expect(rooms.removeUser("cnotloadedaaaaaaaaaaaaaaa", "olga")).toBe(0);
    rooms.dispose();
  });

  it("ignores a stale role change for a removed user until they rejoin", async () => {
    const rooms = manager();
    const eddie = createFakeClient("eddie", "EDITOR");
    await rooms.join(eddie, CANVAS);
    rooms.removeUser(CANVAS, "eddie");
    // The close is still on its way (the socket has not left the room yet).
    expect(rooms.changeRole(CANVAS, "eddie", "VIEWER")).toBe(0);
    expect(eddie.ofType("role_changed")).toEqual([]);
    expect(eddie.role).toBe("EDITOR");

    rooms.leave(eddie);
    const again = createFakeClient("eddie", "EDITOR");
    await rooms.join(again, CANVAS); // Membership was checked again at this join.
    expect(rooms.changeRole(CANVAS, "eddie", "VIEWER")).toBe(1);
    rooms.dispose();
  });
});

describe("deleteCanvas", () => {
  it("closes every client with 4404 and drops the room WITHOUT saving", async () => {
    const rooms = manager();
    const a = createFakeClient("alice");
    const b = createFakeClient("bob");
    const room = await rooms.join(a, CANVAS);
    await rooms.join(b, CANVAS);
    room!.applyUpdate(a, [rect("unsaved")]);
    expect(room!.isDirty()).toBe(true);

    expect(rooms.deleteCanvas(CANVAS)).toBe(2);
    expect(a.closed?.code).toBe(WS_CLOSE.NOT_FOUND);
    expect(b.closed?.code).toBe(WS_CLOSE.NOT_FOUND);
    expect(rooms.size()).toBe(0);
    rooms.leave(a);
    rooms.leave(b);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(store.save).not.toHaveBeenCalled();
    rooms.dispose();
  });

  it("is 0 when no room is open", () => {
    expect(manager().deleteCanvas(CANVAS)).toBe(0);
  });
});

describe("membership re-check (every 5 minutes)", () => {
  it("closes connections whose membership is gone and updates changed roles", async () => {
    store.addMember(CANVAS, "eddie", "EDITOR");
    store.addMember(CANVAS, "vera", "VIEWER");
    store.addMember(CANVAS, "olive", "OWNER");
    const rooms = manager();
    const eddie = createFakeClient("eddie", "EDITOR");
    const vera = createFakeClient("vera", "VIEWER");
    const olive = createFakeClient("olive", "OWNER");
    for (const c of [eddie, vera, olive]) await rooms.join(c, CANVAS);
    const stop = rooms.startMembershipRecheck();

    // The notifications were lost: the database changed behind the WS server's back.
    store.members.delete(`${CANVAS}:eddie`);
    store.addMember(CANVAS, "vera", "EDITOR");

    await vi.advanceTimersByTimeAsync(MEMBERSHIP_RECHECK_MS - 1);
    expect(eddie.closed).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(eddie.closed?.code).toBe(WS_CLOSE.FORBIDDEN);
    expect(vera.role).toBe("EDITOR");
    expect(vera.ofType("role_changed")).toEqual([
      { type: "role_changed", payload: { role: "EDITOR" } },
    ]);
    expect(olive.closed).toBeUndefined();
    expect(olive.ofType("role_changed")).toEqual([]);

    stop();
    store.members.delete(`${CANVAS}:vera`);
    await vi.advanceTimersByTimeAsync(MEMBERSHIP_RECHECK_MS * 2);
    expect(vera.closed).toBeUndefined();
    rooms.dispose();
  });

  it("a database failure is logged and the next round tries again", async () => {
    store.addMember(CANVAS, "eddie", "EDITOR");
    const rooms = manager();
    const eddie = createFakeClient("eddie", "EDITOR");
    await rooms.join(eddie, CANVAS);
    const stop = rooms.startMembershipRecheck();
    store.getMembership.mockRejectedValueOnce(new Error("db down"));
    store.members.delete(`${CANVAS}:eddie`);
    await vi.advanceTimersByTimeAsync(MEMBERSHIP_RECHECK_MS);
    expect(eddie.closed).toBeUndefined();
    await vi.advanceTimersByTimeAsync(MEMBERSHIP_RECHECK_MS);
    expect(eddie.closed?.code).toBe(WS_CLOSE.FORBIDDEN);
    stop();
    rooms.dispose();
  });
});
