import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { createFakeClient, createFakeStore } from "../../fixtures/fakes.js";
import { createRoom } from "../../../src/rooms/room.js";
import { createRoomManager } from "../../../src/rooms/room-manager.js";

const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const logger = pino({ level: "silent" });

function room() {
  const store = createFakeStore();
  store.canvases.set(CANVAS, []);
  return createRoom({
    canvasId: CANVAS,
    elements: [],
    store,
    clock: systemClock,
    logger,
    onMissing: () => undefined,
  });
}

describe("Room.changeRole (role_changed)", () => {
  it("changes every connection of the user and sends each role_changed", () => {
    const r = room();
    const tab1 = createFakeClient("eddie", "EDITOR");
    const tab2 = createFakeClient("eddie", "EDITOR");
    const other = createFakeClient("olga", "EDITOR");
    for (const c of [tab1, tab2, other]) r.addClient(c);

    expect(r.changeRole("eddie", "VIEWER")).toBe(2);
    for (const tab of [tab1, tab2]) {
      expect(tab.role).toBe("VIEWER");
      expect(tab.ofType("role_changed")).toEqual([
        { type: "role_changed", payload: { role: "VIEWER" } },
      ]);
    }
    expect(other.role).toBe("EDITOR");
    expect(other.ofType("role_changed")).toEqual([]);
  });

  it("is a no-op for an unchanged role", () => {
    const r = room();
    const viewer = createFakeClient("vera", "VIEWER");
    r.addClient(viewer);
    expect(r.changeRole("vera", "VIEWER")).toBe(0);
    expect(viewer.setRole).not.toHaveBeenCalled();
    expect(viewer.ofType("role_changed")).toEqual([]);
  });

  it("never changes an OWNER and never gives OWNER", () => {
    const r = room();
    const owner = createFakeClient("olive", "OWNER");
    const editor = createFakeClient("eddie", "EDITOR");
    r.addClient(owner);
    r.addClient(editor);
    expect(r.changeRole("olive", "VIEWER")).toBe(0);
    expect(owner.role).toBe("OWNER");
    expect(r.changeRole("eddie", "OWNER")).toBe(0);
    expect(editor.role).toBe("EDITOR");
    expect([...owner.ofType("role_changed"), ...editor.ofType("role_changed")]).toEqual([]);
  });

  it("ignores users not in the room", () => {
    const r = room();
    r.addClient(createFakeClient("eddie", "EDITOR"));
    expect(r.changeRole("nobody", "VIEWER")).toBe(0);
  });

  it("does not throw when a connection fails (closed), and still changes the others", () => {
    const r = room();
    const broken = createFakeClient("eddie", "EDITOR");
    const tab2 = createFakeClient("eddie", "EDITOR");
    r.addClient(broken);
    r.addClient(tab2);
    broken.send.mockImplementation(() => {
      throw new Error("socket closed");
    });
    expect(() => r.changeRole("eddie", "VIEWER")).not.toThrow();
    expect(tab2.role).toBe("VIEWER");
    expect(tab2.ofType("role_changed")).toHaveLength(1);
  });

  it("refuses a role the shared schema rejects", () => {
    const r = room();
    const editor = createFakeClient("eddie", "EDITOR");
    r.addClient(editor);
    expect(r.changeRole("eddie", "ADMIN" as never)).toBe(0);
    expect(editor.role).toBe("EDITOR");
  });
});

describe("RoomManager.changeRole", () => {
  it("is 0 for a canvas with no live room", () => {
    const manager = createRoomManager({ store: createFakeStore(), clock: systemClock, logger });
    expect(manager.changeRole(CANVAS, "eddie", "VIEWER")).toBe(0);
  });

  it("reaches the clients of a live room", async () => {
    const store = createFakeStore();
    store.canvases.set(CANVAS, []);
    const manager = createRoomManager({ store, clock: systemClock, logger });
    const editor = createFakeClient("eddie", "EDITOR");
    await manager.join(editor, CANVAS);
    expect(manager.changeRole(CANVAS, "eddie", "VIEWER")).toBe(1);
    expect(editor.role).toBe("VIEWER");
    manager.dispose();
  });
});
