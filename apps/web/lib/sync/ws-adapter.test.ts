import { createElement, type CanvasElement, type RoomUser, type ServerMessage } from "@repo/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import { createEditorStore, type EditorStoreApi } from "../store/editor-store";
import { fakeMeasure } from "../test/fake-measure";
import { createSyncSink } from "./sync-sink";
import {
  chunkElements,
  CURSOR_SEND_INTERVAL_MS,
  MAX_OFFLINE_PENDING,
  reconnectDelay,
  resetWsPageState,
  TICKET_RATE_LIMIT_DELAY_MS,
  WsAdapter,
  type SocketLike,
} from "./ws-adapter";

const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const WS_URL = "ws://localhost:8080/ws";

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: unknown[] = [];
  closedWith: number | undefined;
  onopen: SocketLike["onopen"] = null;
  onmessage: SocketLike["onmessage"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number) {
    this.closedWith = code;
    this.readyState = 3;
  }
  /** Server side: the connection opens. */
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /** Server side: the connection closes with `code`. */
  serverClose(code: number) {
    this.readyState = 3;
    this.onclose?.({ code, reason: "" });
  }
  updates() {
    return (this.sent as { type: string; payload: { elements: CanvasElement[] } }[])
      .filter((m) => m.type === "elements_update")
      .map((m) => m.payload.elements);
  }
}

const rect = (id: string, extra: Partial<CanvasElement> = {}) =>
  createElement({
    type: "rectangle",
    id,
    width: 10,
    height: 10,
    ...extra,
  } as never) as CanvasElement;

const roomState = (
  elements: CanvasElement[],
  role: "OWNER" | "EDITOR" | "VIEWER" = "EDITOR",
  users: RoomUser[] = [],
): ServerMessage => ({
  type: "room_state",
  payload: { canvasId: CANVAS, role, elements, users },
});

let sockets: FakeSocket[];
let tickets: number;
let getTicket: ReturnType<typeof vi.fn<() => Promise<string>>>;
let win: EventTarget;
let doc: EventTarget & { visibilityState: DocumentVisibilityState };

beforeEach(() => {
  vi.useFakeTimers();
  resetWsPageState();
  sockets = [];
  tickets = 0;
  getTicket = vi.fn(async () => `ticket-${++tickets}`);
  win = new EventTarget();
  doc = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
});
afterEach(() => {
  vi.useRealTimers();
});

function setup(options: { random?: () => number } = {}) {
  const adapter = new WsAdapter({
    canvasId: CANVAS,
    wsUrl: WS_URL,
    getTicket,
    createSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
    random: options.random ?? (() => 0.5),
    frameScheduler: {
      schedule: (callback) => setTimeout(callback, 16) as unknown as number,
      cancel: (id) => clearTimeout(id),
    },
    window: win,
    document: doc,
  });
  const store = createEditorStore(adapter, { measureText: fakeMeasure, waitForLoad: true });
  adapter.attach(createSyncSink(store));
  const notices: string[] = [];
  const fatal: string[] = [];
  const statuses: string[] = [];
  adapter.subscribeNotice((text) => notices.push(text));
  adapter.subscribeFatal((reason) => fatal.push(reason));
  adapter.subscribeStatus((status) => statuses.push(status));
  return { adapter, store, notices, fatal, statuses };
}

const last = () => sockets[sockets.length - 1]!;

/** Lets the ticket promise resolve, opens the newest socket and answers its join. */
async function joinWith(elements: CanvasElement[], role?: "OWNER" | "EDITOR" | "VIEWER") {
  await vi.advanceTimersByTimeAsync(0);
  last().open();
  last().receive(roomState(elements, role));
}

async function loaded(initial: CanvasElement[] = [], role?: "OWNER" | "EDITOR" | "VIEWER") {
  const ctx = setup();
  const load = ctx.adapter.load();
  await joinWith(initial, role);
  ctx.store.getState().hydrate(await load);
  return ctx;
}

const commit = (store: EditorStoreApi, ...elements: CanvasElement[]) =>
  store.getState().commit(elements);

describe("connecting", () => {
  it("gets a ticket, opens the socket, sends join_room and loads room_state", async () => {
    const { adapter, statuses } = setup();
    const load = adapter.load();
    expect(adapter.status).toBe("connecting");
    await vi.advanceTimersByTimeAsync(0);
    expect(last().url).toBe(`${WS_URL}?ticket=ticket-1`);
    last().open();
    expect(last().sent).toEqual([{ type: "join_room", payload: { canvasId: CANVAS } }]);
    last().receive(roomState([rect("a")]));
    expect((await load).map((e) => e.id)).toEqual(["a"]);
    expect(adapter.status).toBe("saved");
    expect(statuses).toEqual(["saved"]);
  });

  it("passes the role from room_state into the store", async () => {
    const { store } = await loaded([], "OWNER");
    expect(store.getState().role).toBe("OWNER");
  });
});

describe("sending", () => {
  it("coalesces changes by id for 50 ms (latest wins)", async () => {
    const { store } = await loaded([rect("a")]);
    commit(store, { ...store.getState().elements.get("a")!, x: 1 });
    commit(store, { ...store.getState().elements.get("a")!, x: 2 });
    commit(store, rect("b"));
    await vi.advanceTimersByTimeAsync(49);
    expect(last().updates()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const [batch] = last().updates();
    expect(batch?.map((e) => [e.id, e.x])).toEqual([
      ["a", 2],
      ["b", 0],
    ]);
    expect(batch?.[0]).toEqual(store.getState().elements.get("a"));
  });

  it("sends at most 200 elements per message", async () => {
    const { store } = await loaded();
    commit(store, ...Array.from({ length: 450 }, (_, i) => rect(`e${i}`)));
    await vi.advanceTimersByTimeAsync(50);
    expect(
      last()
        .updates()
        .map((chunk) => chunk.length),
    ).toEqual([200, 200, 50]);
  });

  it("queues while not joined and sends once joined", async () => {
    const { adapter, store } = await loaded();
    last().serverClose(1006);
    commit(store, rect("offline-1"));
    await vi.advanceTimersByTimeAsync(500);
    expect(adapter.status).toBe("offline");
    await vi.advanceTimersByTimeAsync(1000);
    last().open();
    expect(last().updates()).toEqual([]);
    last().receive(roomState([]));
    expect(
      last()
        .updates()
        .flat()
        .map((e) => e.id),
    ).toEqual(["offline-1"]);
  });

  it("does not send a queued copy that a newer remote copy beat before the flush", async () => {
    const { store } = await loaded([rect("a", { version: 1 })]);
    commit(store, { ...store.getState().elements.get("a")!, x: 5 }); // local v2
    const remote = { ...rect("a"), version: 9, x: 100 };
    store.getState().applyRemoteElements([remote]);
    await vi.advanceTimersByTimeAsync(50);
    expect(last().updates()).toEqual([]);
  });

  it("a from:'server' correction equal to the local copy sends nothing", async () => {
    const { store } = await loaded([rect("a")]);
    const local = store.getState().elements.get("a")!;
    last().receive({ type: "elements_update", payload: { from: "server", elements: [local] } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().updates()).toEqual([]);
    expect(store.getState().elements.get("a")).toBe(local);
  });

  it("applies other users' updates once per frame without sending them back", async () => {
    const { store } = await loaded([rect("a")]);
    const newer = { ...store.getState().elements.get("a")!, version: 5, x: 42 };
    last().receive({ type: "elements_update", payload: { from: "bob", elements: [newer] } });
    expect(store.getState().elements.get("a")?.x).toBe(0);
    await vi.advanceTimersByTimeAsync(16);
    expect(store.getState().elements.get("a")).toEqual(newer);
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().updates()).toEqual([]);
    expect(store.getState().history.undoStack).toHaveLength(0);
  });

  it("flushes at once on pagehide and when the tab is hidden", async () => {
    const { store } = await loaded();
    commit(store, rect("a"));
    win.dispatchEvent(new Event("pagehide"));
    expect(last().updates()).toHaveLength(1);
    commit(store, rect("b"));
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(last().updates()).toHaveLength(2);
  });

  it(`caps the offline queue at ${MAX_OFFLINE_PENDING} with a notice; the rest syncs on reconnect`, async () => {
    const { store, notices } = await loaded();
    last().serverClose(1006);
    const many = Array.from({ length: MAX_OFFLINE_PENDING + 2 }, (_, i) => rect(`o${i}`));
    commit(store, ...many);
    expect(notices).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    await joinWith([]);
    // The reconnect merge resends every local element the server does not have.
    expect(
      new Set(
        last()
          .updates()
          .flat()
          .map((e) => e.id),
      ).size,
    ).toBe(MAX_OFFLINE_PENDING + 2);
  });
});

describe("chunkElements", () => {
  it("splits by count and by serialized size; an oversized element goes alone", () => {
    const small = Array.from({ length: 5 }, (_, i) => rect(`s${i}`));
    expect(chunkElements(small, 2).map((c) => c.length)).toEqual([2, 2, 1]);
    const one = JSON.stringify(small[0]).length;
    expect(chunkElements(small, 200, one * 2 + 100).map((c) => c.length)).toEqual([2, 2, 1]);
    const huge = rect("h", { text: "x".repeat(4000) } as never);
    expect(
      chunkElements([small[0]!, huge, small[1]!], 200, 1000).map((c) => c.map((e) => e.id)),
    ).toEqual([["s0"], ["h"], ["s1"]]);
  });
});

describe("saved status (ack rule)", () => {
  it("is saving until saved.ack equals the messages sent on this connection", async () => {
    const { adapter, store } = await loaded();
    commit(store, rect("a"));
    expect(adapter.status).toBe("saving");
    expect(adapter.hasUnsavedChanges()).toBe(true);
    await vi.advanceTimersByTimeAsync(50);
    commit(store, rect("b"));
    await vi.advanceTimersByTimeAsync(50);
    last().receive({ type: "saved", payload: { at: new Date().toISOString(), ack: 1 } });
    expect(adapter.status).toBe("saving");
    last().receive({ type: "saved", payload: { at: new Date().toISOString(), ack: 2 } });
    expect(adapter.status).toBe("saved");
    expect(adapter.hasUnsavedChanges()).toBe(false);
  });

  it("resets sent, dropped and lastAck on every reconnect", async () => {
    const { adapter, store } = await loaded();
    for (const id of ["a", "b", "c"]) {
      commit(store, rect(id));
      await vi.advanceTimersByTimeAsync(50);
    }
    last().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1000);
    const server = [...store.getState().elements.values()];
    await joinWith(server);
    commit(store, rect("d"));
    await vi.advanceTimersByTimeAsync(50);
    expect(last().updates()).toHaveLength(1);
    // ack 1 on the new connection is enough, whatever the old one sent.
    last().receive({ type: "saved", payload: { at: new Date().toISOString(), ack: 1 } });
    expect(adapter.status).toBe("saved");
  });

  it("ignores saved messages from an old connection", async () => {
    const { adapter, store } = await loaded();
    commit(store, rect("a"));
    await vi.advanceTimersByTimeAsync(50);
    const old = last();
    old.serverClose(1006);
    old.receive({ type: "saved", payload: { at: new Date().toISOString(), ack: 1 } });
    expect(adapter.status).toBe("offline");
  });
});

describe("reconnecting", () => {
  it("backs off 1, 2, 4, 8, 15, 15 s with a new ticket each time, and resets after a join", async () => {
    const { adapter } = await loaded();
    const delays: number[] = [];
    for (let i = 0; i < 6; i++) {
      const count = sockets.length;
      last().serverClose(1006);
      const start = Date.now();
      while (sockets.length === count) await vi.advanceTimersByTimeAsync(100);
      delays.push(Date.now() - start);
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 15000, 15000]);
    expect(sockets.map((s) => s.url.split("=")[1])).toEqual(
      Array.from({ length: 7 }, (_, i) => `ticket-${i + 1}`),
    );
    expect(adapter.status).toBe("offline");
    last().open();
    last().receive(roomState([]));
    last().serverClose(1006);
    const count = sockets.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets.length).toBe(count + 1);
  });

  it("keeps the jitter within +-20% and never above 15 s", () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const base = Math.min(1000 * 2 ** attempt, 15000);
      expect(reconnectDelay(attempt, () => 0)).toBe(Math.round(base * 0.8));
      expect(reconnectDelay(attempt, () => 1)).toBe(Math.min(15000, Math.round(base * 1.2)));
      expect(reconnectDelay(attempt, () => 0.5)).toBe(base);
    }
  });

  it("merges room_state after a reconnect: local newer is resent, server newer is kept", async () => {
    const { store } = await loaded([rect("a", { version: 2 }), rect("b", { version: 2 })]);
    const localA = { ...store.getState().elements.get("a")!, x: 7, version: 5 };
    store.getState().applyRemoteElements([localA]); // pretend local edits reached v5
    last().serverClose(1006);
    commit(store, rect("offline-only"));
    await vi.advanceTimersByTimeAsync(1000);
    const serverB = { ...rect("b"), version: 9, x: 99 };
    await joinWith([{ ...localA, version: 3, x: 1 }, serverB, rect("remote-new")]);
    const state = store.getState().elements;
    expect(state.get("a")).toBe(localA);
    expect(state.get("b")).toEqual(serverB);
    expect(state.has("remote-new")).toBe(true);
    expect(
      last()
        .updates()
        .flat()
        .map((e) => e.id)
        .sort(),
    ).toEqual(["a", "offline-only"]);
  });

  it("undo after a reconnect merge does not throw or bring back a server-deleted element", async () => {
    const { store } = await loaded();
    store.getState().commit([rect("mine")], { history: true });
    const mine = store.getState().elements.get("mine")!;
    store.getState().commit([{ ...mine, x: 50 }], { history: true });
    last().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1000);
    const deleted = { ...mine, version: mine.version + 10, isDeleted: true };
    await joinWith([deleted]);
    expect(() => store.getState().undo()).not.toThrow();
    expect(store.getState().elements.get("mine")?.isDeleted).toBe(true);
  });

  it("reconnects at once when the browser goes online or the tab becomes visible", async () => {
    await loaded();
    last().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1000);
    last().serverClose(1006); // now waiting 2 s
    const count = sockets.length;
    win.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets.length).toBe(count + 1);
    last().serverClose(1006);
    doc.visibilityState = "visible";
    doc.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets.length).toBe(count + 2);
  });

  it("never retries after 4403 or 4404", async () => {
    for (const [code, reason] of [
      [4403, "forbidden"],
      [4404, "not_found"],
    ] as const) {
      resetWsPageState();
      const { adapter, fatal } = await loaded();
      const count = sockets.length;
      last().serverClose(code);
      win.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(sockets.length).toBe(count);
      expect(fatal).toEqual([reason]);
      expect(adapter.status).toBe("offline");
      adapter.dispose();
    }
  });

  it("error REMOVED stops at once as 'forbidden' (no re-sync, no 4404 later)", async () => {
    const { adapter, store, fatal, notices } = await loaded([rect("a")]);
    commit(store, rect("unsent"));
    const count = sockets.length;
    last().receive({ type: "error", payload: { code: "REMOVED", message: "Removed" } });
    last().serverClose(4403);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fatal).toEqual(["forbidden"]);
    expect(sockets.length).toBe(count);
    expect(notices).toEqual([]);
    adapter.dispose();
  });

  it("4401: one immediate retry with a new ticket, then sign in; one such retry per page load", async () => {
    const first = await loaded();
    last().serverClose(4401);
    await vi.advanceTimersByTimeAsync(0);
    expect(sockets).toHaveLength(2);
    expect(getTicket).toHaveBeenCalledTimes(2);
    last().serverClose(4401);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(2);
    expect(first.fatal).toEqual(["unauthenticated"]);

    const second = await loaded();
    last().serverClose(4401);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(second.fatal).toEqual(["unauthenticated"]);
  });
});

describe("ticket request failures", () => {
  it("network error: offline, then retries with backoff", async () => {
    getTicket.mockRejectedValueOnce(new ApiError("NETWORK_ERROR", 0, "offline"));
    const { adapter } = setup();
    void adapter.load();
    await vi.advanceTimersByTimeAsync(0);
    expect(adapter.status).toBe("offline");
    expect(sockets).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sockets).toHaveLength(1);
  });

  it("401: sign in, no retry", async () => {
    getTicket.mockRejectedValueOnce(new ApiError("UNAUTHENTICATED", 401, "Please sign in."));
    const { adapter, fatal } = setup();
    void adapter.load();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fatal).toEqual(["unauthenticated"]);
    expect(getTicket).toHaveBeenCalledTimes(1);
  });

  it("429: waits longer, and is not a session problem", async () => {
    getTicket.mockRejectedValueOnce(new ApiError("RATE_LIMITED", 429, "Slow down"));
    const { adapter, fatal } = setup();
    void adapter.load();
    await vi.advanceTimersByTimeAsync(TICKET_RATE_LIMIT_DELAY_MS - 1);
    expect(getTicket).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(getTicket).toHaveBeenCalledTimes(2);
    expect(fatal).toEqual([]);
  });
});

describe("refused changes", () => {
  it("CANVAS_FULL: a notice, then the server copy wins after a re-sync", async () => {
    const { store, notices } = await loaded([rect("a")]);
    commit(store, rect("refused"));
    await vi.advanceTimersByTimeAsync(50);
    last().receive({ type: "error", payload: { code: "CANVAS_FULL", message: "Full" } });
    expect(notices[0]).toMatch(/full/i);
    await joinWith([rect("a")]);
    expect([...store.getState().elements.keys()]).toEqual(["a"]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().updates()).toEqual([]);
  });

  it("viewers: a commit changes nothing and sends nothing", async () => {
    const server = rect("a");
    const { store } = await loaded([server], "VIEWER");
    commit(store, { ...store.getState().elements.get("a")!, x: 300 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().updates()).toEqual([]);
    expect(store.getState().elements.get("a")).toEqual(server);
  });

  it("sendElements drops everything while the role is VIEWER", async () => {
    const server = rect("a");
    const { adapter, store } = await loaded([server], "VIEWER");
    adapter.sendElements([{ ...server, x: 300, version: 9 }, rect("new")]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().updates()).toEqual([]);
    expect(adapter.hasUnsavedChanges()).toBe(false);
    expect(adapter.status).toBe("saved");
    expect([...store.getState().elements.values()]).toEqual([server]);
  });
});

describe("role changes (role_changed)", () => {
  const roleChanged = (role: "EDITOR" | "VIEWER"): ServerMessage => ({
    type: "role_changed",
    payload: { role },
  });

  it("downgrade: read-only at once, unsent changes dropped, server copy wins, a notice", async () => {
    const server = rect("a");
    const { adapter, store, notices } = await loaded([server], "EDITOR");
    commit(store, rect("unsent"));
    expect(adapter.hasUnsavedChanges()).toBe(true);
    last().receive(roleChanged("VIEWER"));
    expect(store.getState().role).toBe("VIEWER");
    expect(store.getState().canEdit).toBe(false);
    expect(notices).toEqual(["You can now only view this canvas."]);
    expect(adapter.hasUnsavedChanges()).toBe(false);
    // Reconnects for a fresh room_state; the old socket sent nothing more.
    const old = sockets[0]!;
    await joinWith([server], "VIEWER");
    expect(sockets).toHaveLength(2);
    expect(old.updates()).toEqual([]);
    expect([...store.getState().elements.values()]).toEqual([server]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(last().updates()).toEqual([]);
    expect(notices).toHaveLength(1);
  });

  it("downgrade during a text edit: the edit is discarded with the notice", async () => {
    const { store, notices } = await loaded([rect("a")], "EDITOR");
    store.getState().editText("a");
    store.getState().updateTextEdit("typed");
    last().receive(roleChanged("VIEWER"));
    expect(store.getState().textEdit).toBeNull();
    expect(notices).toEqual([
      "You can now only view this canvas. Your unsaved text was discarded.",
    ]);
  });

  it("upgrade: editable again without reconnecting, with a notice", async () => {
    const { store, notices } = await loaded([rect("a")], "VIEWER");
    last().receive(roleChanged("EDITOR"));
    expect(store.getState().canEdit).toBe(true);
    expect(notices).toEqual(["You can now edit this canvas."]);
    commit(store, rect("b"));
    await vi.advanceTimersByTimeAsync(50);
    expect(sockets).toHaveLength(1);
    expect(
      last()
        .updates()
        .flat()
        .map((e) => e.id),
    ).toEqual(["b"]);
  });

  it("an unchanged role does nothing", async () => {
    const { notices } = await loaded([rect("a")], "VIEWER");
    last().receive(roleChanged("VIEWER"));
    await vi.advanceTimersByTimeAsync(100);
    expect(notices).toEqual([]);
    expect(sockets).toHaveLength(1);
  });

  it("a downgrade found at reconnect (room_state) also makes the store read-only", async () => {
    const { store, notices } = await loaded([rect("a")], "EDITOR");
    last().serverClose(1006);
    await vi.advanceTimersByTimeAsync(1200);
    await joinWith([rect("a")], "VIEWER");
    expect(store.getState().canEdit).toBe(false);
    expect(notices).toEqual(["You can now only view this canvas."]);
  });
});

describe("lifecycle", () => {
  it("StrictMode: dispose from the first mount does not close the second; one live socket", async () => {
    const { adapter, store } = setup();
    const firstLoad = adapter.load();
    adapter.dispose();
    const secondLoad = adapter.load();
    await vi.advanceTimersByTimeAsync(0);
    const live = sockets.filter((s) => s.readyState !== 3);
    expect(live).toHaveLength(1);
    live[0]!.open();
    live[0]!.receive(roomState([rect("a")]));
    expect(await secondLoad).toHaveLength(1);
    expect(firstLoad).toBe(secondLoad);
    store.getState().hydrate(await secondLoad);
    expect(live[0]!.closedWith).toBeUndefined();
  });

  it("dispose sends what is queued, closes with 1000 and clears every timer", async () => {
    const { adapter, store } = await loaded();
    commit(store, rect("a"));
    last().receive({
      type: "elements_update",
      payload: { from: "bob", elements: [rect("b")] },
    });
    adapter.dispose();
    expect(
      last()
        .updates()
        .flat()
        .map((e) => e.id),
    ).toEqual(["a"]);
    expect(last().closedWith).toBe(1000);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sockets).toHaveLength(1);
  });

  it("dispose while waiting to reconnect cancels the retry", async () => {
    const { adapter } = await loaded();
    last().serverClose(1006);
    adapter.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("presence (collaborators)", () => {
  const asha: RoomUser = { userId: "u-asha", name: "Asha", color: "#b91c1c" };
  const ben: RoomUser = { userId: "u-ben", name: "Ben", color: "#1c5fc4" };
  const me: RoomUser = { userId: "u-me", name: "Me", color: "#2b7a3a" };

  const collaborators = (store: EditorStoreApi) =>
    Object.fromEntries(store.getState().collaborators);

  async function present(users: RoomUser[]) {
    const ctx = setup();
    void ctx.adapter.load();
    await vi.advanceTimersByTimeAsync(0);
    last().open();
    last().receive(roomState([], "EDITOR", users));
    return ctx;
  }

  it("starts empty", () => {
    expect(setup().store.getState().collaborators.size).toBe(0);
  });

  it("fills the map from room_state", async () => {
    const { store } = await present([me, asha]);
    expect(collaborators(store)).toEqual({
      "u-me": { name: "Me", color: me.color },
      "u-asha": { name: "Asha", color: asha.color },
    });
  });

  it("adds on user_joined and removes on user_left", async () => {
    const { store } = await present([me]);
    last().receive({ type: "user_joined", payload: asha });
    last().receive({ type: "user_joined", payload: ben });
    expect(Object.keys(collaborators(store))).toEqual(["u-me", "u-asha", "u-ben"]);
    last().receive({ type: "user_left", payload: { userId: "u-asha" } });
    expect(Object.keys(collaborators(store))).toEqual(["u-me", "u-ben"]);
  });

  it("keeps the same map for a user_left of someone unknown (no needless re-render)", async () => {
    const { store } = await present([me, asha]);
    const before = store.getState().collaborators;
    last().receive({ type: "user_left", payload: { userId: "u-nobody" } });
    expect(store.getState().collaborators).toBe(before);
  });

  it("never touches the elements", async () => {
    const { store } = await present([me]);
    const elements = store.getState().elements;
    last().receive({ type: "user_joined", payload: asha });
    last().receive({ type: "user_left", payload: { userId: "u-asha" } });
    expect(store.getState().elements).toBe(elements);
  });

  it("clears the others when the connection drops, and rebuilds from the next room_state", async () => {
    const { store } = await present([me, asha, ben]);
    last().serverClose(1006);
    expect(store.getState().collaborators.size).toBe(0);

    await vi.advanceTimersByTimeAsync(1000);
    last().open();
    expect(store.getState().collaborators.size).toBe(0);
    last().receive(roomState([], "EDITOR", [me, ben]));
    // Asha left while we were away: no stale entry.
    expect(Object.keys(collaborators(store))).toEqual(["u-me", "u-ben"]);
  });

  it("clears on a resync reconnect too (refused change)", async () => {
    const { store } = await present([me, asha]);
    last().receive({ type: "error", payload: { code: "RATE_LIMITED", message: "slow" } });
    expect(store.getState().collaborators.size).toBe(0);
  });

  it("ignores presence from an older socket", async () => {
    const { store } = await present([me]);
    const old = last();
    old.serverClose(1006);
    await vi.advanceTimersByTimeAsync(1000);
    last().open();
    last().receive(roomState([], "EDITOR", [me]));
    old.receive({ type: "user_joined", payload: asha });
    expect(Object.keys(collaborators(store))).toEqual(["u-me"]);
  });
});

describe("cursors: sending", () => {
  const cursorMessages = (socket: FakeSocket) =>
    (socket.sent as { type: string; payload: unknown }[]).filter((m) =>
      m.type.startsWith("cursor_"),
    );

  it("sends nothing before the join, and keeps nothing for later", async () => {
    const ctx = setup();
    void ctx.adapter.load();
    await vi.advanceTimersByTimeAsync(0);
    last().open();
    ctx.adapter.sendCursor({ x: 1, y: 1 });
    last().receive(roomState([]));
    await vi.advanceTimersByTimeAsync(200);
    expect(cursorMessages(last())).toEqual([]);
  });

  it("sends the first point at once, then at most one per 50 ms with the latest point", async () => {
    const { adapter } = await loaded();
    expect(CURSOR_SEND_INTERVAL_MS).toBe(50);
    adapter.sendCursor({ x: 1, y: 1 });
    adapter.sendCursor({ x: 2, y: 2 });
    adapter.sendCursor({ x: 3, y: 3 });
    expect(cursorMessages(last())).toEqual([{ type: "cursor_move", payload: { x: 1, y: 1 } }]);
    await vi.advanceTimersByTimeAsync(50);
    expect(cursorMessages(last())).toEqual([
      { type: "cursor_move", payload: { x: 1, y: 1 } },
      { type: "cursor_move", payload: { x: 3, y: 3 } },
    ]);
  });

  it("stays at about 20 per second under a 120 Hz pointer for a second", async () => {
    const { adapter } = await loaded();
    for (let i = 0; i < 120; i++) {
      adapter.sendCursor({ x: i, y: 0 });
      await vi.advanceTimersByTimeAsync(1000 / 120);
    }
    const sent = cursorMessages(last()).length;
    expect(sent).toBeGreaterThanOrEqual(19);
    expect(sent).toBeLessThanOrEqual(21);
  });

  it("sends cursor_leave once on null, dropping a pending point", async () => {
    const { adapter } = await loaded();
    adapter.sendCursor({ x: 1, y: 1 });
    adapter.sendCursor({ x: 2, y: 2 }); // pending
    adapter.sendCursor(null);
    adapter.sendCursor(null);
    await vi.advanceTimersByTimeAsync(200);
    expect(cursorMessages(last())).toEqual([
      { type: "cursor_move", payload: { x: 1, y: 1 } },
      { type: "cursor_leave", payload: {} },
    ]);
  });

  it("sends no cursor_leave when no cursor was shown", async () => {
    const { adapter } = await loaded();
    adapter.sendCursor(null);
    expect(cursorMessages(last())).toEqual([]);
  });

  it("drops a pending point when the connection drops, and sends nothing while offline", async () => {
    const { adapter } = await loaded();
    adapter.sendCursor({ x: 1, y: 1 });
    adapter.sendCursor({ x: 2, y: 2 }); // pending
    const old = last();
    old.serverClose(1006);
    adapter.sendCursor({ x: 3, y: 3 });
    await vi.advanceTimersByTimeAsync(500);
    expect(cursorMessages(old)).toEqual([{ type: "cursor_move", payload: { x: 1, y: 1 } }]);
  });

  it("never touches the element queue, the store elements or the save status", async () => {
    const { adapter, store } = await loaded();
    const elements = store.getState().elements;
    const status = adapter.status;
    for (let i = 0; i < 10; i++) {
      adapter.sendCursor({ x: i, y: i });
      await vi.advanceTimersByTimeAsync(60);
    }
    adapter.sendCursor(null);
    expect(last().updates()).toEqual([]);
    expect(adapter.hasUnsavedChanges()).toBe(false);
    expect(adapter.status).toBe(status);
    expect(store.getState().elements).toBe(elements);
  });
});

describe("cursors: receiving", () => {
  const asha: RoomUser = { userId: "u-asha", name: "Asha", color: "#b91c1c" };

  async function present() {
    const ctx = setup();
    void ctx.adapter.load();
    await vi.advanceTimersByTimeAsync(0);
    last().open();
    last().receive(roomState([], "EDITOR", [asha]));
    return ctx;
  }

  const cursorUpdate = (x: number, userId = "u-asha"): ServerMessage => ({
    type: "cursor_update",
    payload: { userId, x, y: x },
  });

  it("applies cursor_update on the next frame, latest point only, with lastSeen", async () => {
    const { store } = await present();
    last().receive(cursorUpdate(1));
    last().receive(cursorUpdate(2));
    expect(store.getState().remoteCursors.size).toBe(0);
    await vi.advanceTimersByTimeAsync(16);
    expect(store.getState().remoteCursors.get("u-asha")).toEqual({
      x: 2,
      y: 2,
      lastSeen: Date.now() - 16,
      stale: false,
    });
  });

  it("removes the cursor at once on cursor_left, also dropping a queued point", async () => {
    const { store } = await present();
    last().receive(cursorUpdate(1));
    await vi.advanceTimersByTimeAsync(16);
    last().receive(cursorUpdate(2));
    last().receive({ type: "cursor_left", payload: { userId: "u-asha" } });
    expect(store.getState().remoteCursors.size).toBe(0);
    await vi.advanceTimersByTimeAsync(16);
    expect(store.getState().remoteCursors.size).toBe(0);
  });

  it("removes the cursor at once on user_left", async () => {
    const { store } = await present();
    last().receive(cursorUpdate(1));
    await vi.advanceTimersByTimeAsync(16);
    last().receive({ type: "user_left", payload: { userId: "u-asha" } });
    expect(store.getState().remoteCursors.size).toBe(0);
  });

  it("clears every cursor when the connection drops", async () => {
    const { store } = await present();
    last().receive(cursorUpdate(1));
    await vi.advanceTimersByTimeAsync(16);
    last().serverClose(1006);
    expect(store.getState().remoteCursors.size).toBe(0);
    await vi.advanceTimersByTimeAsync(16);
    expect(store.getState().remoteCursors.size).toBe(0);
  });

  it("does not re-render anything for cursor traffic: elements and collaborators keep identity", async () => {
    const { store } = await present();
    const { elements, collaborators } = store.getState();
    for (let i = 0; i < 20; i++) last().receive(cursorUpdate(i));
    await vi.advanceTimersByTimeAsync(16);
    expect(store.getState().elements).toBe(elements);
    expect(store.getState().collaborators).toBe(collaborators);
  });
});
