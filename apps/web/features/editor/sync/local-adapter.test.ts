import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_DELAY_MS, GUEST_SCENE_KEY, LocalAdapter } from "./local-adapter";
import type { SyncAdapter, SyncStatus } from "@/shared/sync/sync-adapter";

class MemoryStorage {
  readonly data = new Map<string, string>();
  failWrites = false;
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error("QuotaExceededError");
    this.data.set(key, value);
  }
}

function fakeDocument() {
  return Object.assign(new EventTarget(), {
    visibilityState: "visible" as DocumentVisibilityState,
  });
}

function setup(stored?: unknown) {
  const storage = new MemoryStorage();
  if (stored !== undefined) {
    storage.data.set(GUEST_SCENE_KEY, typeof stored === "string" ? stored : JSON.stringify(stored));
  }
  const win = new EventTarget();
  const doc = fakeDocument();
  const adapter = new LocalAdapter({ storage, window: win, document: doc });
  return { storage, win, doc, adapter };
}

function savedElements(storage: MemoryStorage): CanvasElement[] {
  const raw = storage.data.get(GUEST_SCENE_KEY);
  return raw ? (JSON.parse(raw) as { elements: CanvasElement[] }).elements : [];
}

const rect = () => createElement({ type: "rectangle", x: 10 });

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("LocalAdapter.load", () => {
  it("returns an empty scene when nothing is stored", async () => {
    expect(await setup().adapter.load()).toEqual([]);
  });

  it("returns the stored elements", async () => {
    const a = rect();
    const b = createElement({ type: "text", text: "Hi" });
    expect(await setup({ version: 1, elements: [a, b] }).adapter.load()).toEqual([a, b]);
  });

  it("ignores data that is not JSON", async () => {
    expect(await setup("{not json").adapter.load()).toEqual([]);
    expect(console.warn).toHaveBeenCalled();
  });

  it("ignores data in an unknown format", async () => {
    expect(await setup({ version: 2, elements: [rect()] }).adapter.load()).toEqual([]);
    expect(await setup([rect()]).adapter.load()).toEqual([]);
  });

  it("drops invalid elements and keeps the valid ones", async () => {
    const good = rect();
    const bad = { ...rect(), opacity: 500 };
    const loaded = await setup({
      version: 1,
      elements: [good, bad, { nonsense: true }],
    }).adapter.load();
    expect(loaded).toEqual([good]);
  });

  it("drops tombstones", async () => {
    const live = rect();
    const deleted = { ...rect(), isDeleted: true };
    expect(await setup({ version: 1, elements: [live, deleted] }).adapter.load()).toEqual([live]);
  });

  it("returns an empty scene when storage cannot be read", async () => {
    const { adapter, storage } = setup();
    vi.spyOn(storage, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(await adapter.load()).toEqual([]);
  });
});

describe("LocalAdapter autosave", () => {
  it(`saves ${AUTOSAVE_DELAY_MS} ms after the last change`, async () => {
    const { adapter, storage } = setup();
    await adapter.load();
    const a = rect();
    adapter.sendElements([a]);
    vi.advanceTimersByTime(AUTOSAVE_DELAY_MS - 1);
    expect(storage.data.has(GUEST_SCENE_KEY)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(savedElements(storage)).toEqual([a]);
  });

  it("debounces: a new change restarts the timer and one write holds both", async () => {
    const { adapter, storage } = setup();
    await adapter.load();
    const setItem = vi.spyOn(storage, "setItem");
    const a = rect();
    const b = rect();
    adapter.sendElements([a]);
    vi.advanceTimersByTime(400);
    adapter.sendElements([b]);
    vi.advanceTimersByTime(400);
    expect(setItem).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(savedElements(storage)).toEqual([a, b]);
  });

  it("keeps the loaded scene and applies changes on top", async () => {
    const a = rect();
    const { adapter, storage } = setup({ version: 1, elements: [a] });
    await adapter.load();
    const movedA = { ...a, x: 99, version: 2 };
    const b = rect();
    adapter.sendElements([movedA, b]);
    vi.runAllTimers();
    expect(savedElements(storage)).toEqual([movedA, b]);
  });

  it("does not save tombstones", async () => {
    const a = rect();
    const b = rect();
    const { adapter, storage } = setup({ version: 1, elements: [a, b] });
    await adapter.load();
    adapter.sendElements([{ ...a, isDeleted: true, version: 2 }]);
    vi.runAllTimers();
    expect(savedElements(storage)).toEqual([b]);
  });

  it("writes the scene in the versioned format", async () => {
    const { adapter, storage } = setup();
    await adapter.load();
    adapter.sendElements([rect()]);
    vi.runAllTimers();
    expect(JSON.parse(storage.data.get(GUEST_SCENE_KEY) ?? "")).toMatchObject({ version: 1 });
  });

  it("saves at once when the page becomes hidden", async () => {
    const { adapter, storage, doc } = setup();
    await adapter.load();
    adapter.sendElements([rect()]);
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(savedElements(storage)).toHaveLength(1);
  });

  it("does not save when the page becomes visible", async () => {
    const { adapter, storage, doc } = setup();
    await adapter.load();
    adapter.sendElements([rect()]);
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(storage.data.has(GUEST_SCENE_KEY)).toBe(false);
  });

  it("saves at once on pagehide", async () => {
    const { adapter, storage, win } = setup();
    await adapter.load();
    adapter.sendElements([rect()]);
    win.dispatchEvent(new Event("pagehide"));
    expect(savedElements(storage)).toHaveLength(1);
  });

  it("dispose saves pending changes and stops listening", async () => {
    const { adapter, storage, win } = setup();
    await adapter.load();
    adapter.sendElements([rect()]);
    adapter.dispose();
    expect(savedElements(storage)).toHaveLength(1);
    const setItem = vi.spyOn(storage, "setItem");
    win.dispatchEvent(new Event("pagehide"));
    vi.runAllTimers();
    expect(setItem).not.toHaveBeenCalled();
  });
});

describe("LocalAdapter status", () => {
  it("goes saving -> saved and notifies subscribers", async () => {
    const { adapter } = setup();
    await adapter.load();
    const seen: SyncStatus[] = [];
    const unsubscribe = adapter.subscribeStatus((status) => seen.push(status));
    expect(adapter.status).toBe("saved");
    adapter.sendElements([rect()]);
    expect(adapter.status).toBe("saving");
    vi.runAllTimers();
    expect(adapter.status).toBe("saved");
    expect(seen).toEqual(["saving", "saved"]);
    unsubscribe();
    adapter.sendElements([rect()]);
    expect(seen).toEqual(["saving", "saved"]);
  });

  it("is offline when storage cannot be written", async () => {
    const { adapter, storage } = setup();
    await adapter.load();
    storage.failWrites = true;
    adapter.sendElements([rect()]);
    vi.runAllTimers();
    expect(adapter.status).toBe("offline");
    expect(console.warn).toHaveBeenCalled();
  });
});

describe("cursors", () => {
  it("sendCursor does nothing for a guest (no storage, no timers)", () => {
    const { adapter, storage } = setup();
    const sync: SyncAdapter = adapter;
    sync.sendCursor?.({ x: 1, y: 2 });
    sync.sendCursor?.(null);
    expect(storage.data.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
