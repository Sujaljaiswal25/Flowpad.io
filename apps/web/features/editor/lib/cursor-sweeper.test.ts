import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { createEditorStore } from "../store/editor-store";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { CURSOR_FADE_MS, CURSOR_STALE_MS } from "./cursor-expiry";
import { createCursorSweeper, SWEEP_INTERVAL_MS } from "./cursor-sweeper";

const adapter: SyncAdapter = {
  load: async () => [],
  sendElements: () => undefined,
  status: "saved",
  subscribeStatus: () => () => undefined,
  dispose: () => undefined,
};

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const setup = () => createEditorStore(adapter, { measureText: fakeMeasure });

const seen = (x = 1) => ({ x, y: x, lastSeen: Date.now(), stale: false });

describe("createCursorSweeper", () => {
  it("runs no interval while there are no cursors", () => {
    const store = setup();
    createCursorSweeper(store);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts with the first cursor, fades and removes it, then stops", () => {
    const store = setup();
    createCursorSweeper(store);
    store.getState().updateRemoteCursors(new Map([["a", seen()]]));
    expect(vi.getTimerCount()).toBe(1);

    vi.advanceTimersByTime(CURSOR_STALE_MS);
    expect(store.getState().remoteCursors.get("a")?.stale).toBe(true);

    vi.advanceTimersByTime(CURSOR_FADE_MS + SWEEP_INTERVAL_MS);
    expect(store.getState().remoteCursors.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stops when the cursors are cleared (user_left, disconnect)", () => {
    const store = setup();
    createCursorSweeper(store);
    store.getState().updateRemoteCursors(new Map([["a", seen()]]));
    store.getState().clearRemoteCursors();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps one interval however many cursors arrive", () => {
    const store = setup();
    createCursorSweeper(store);
    for (let i = 0; i < 20; i++) {
      store.getState().updateRemoteCursors(new Map([[`u${i}`, seen(i)]]));
    }
    expect(vi.getTimerCount()).toBe(1);
  });

  it("stops on dispose (unmount) and ignores the store afterwards", () => {
    const store = setup();
    const sweeper = createCursorSweeper(store);
    store.getState().updateRemoteCursors(new Map([["a", seen()]]));
    sweeper.dispose();
    expect(vi.getTimerCount()).toBe(0);
    store.getState().updateRemoteCursors(new Map([["b", seen()]]));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("StrictMode (mount, unmount, mount) leaves exactly one interval, none after unmount", () => {
    const store = setup();
    store.getState().updateRemoteCursors(new Map([["a", seen()]]));
    const first = createCursorSweeper(store);
    first.dispose();
    const second = createCursorSweeper(store);
    expect(vi.getTimerCount()).toBe(1);
    second.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
