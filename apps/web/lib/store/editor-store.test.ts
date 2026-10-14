import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import type { SyncAdapter } from "../sync/sync-adapter";
import { createEditorStore } from "./editor-store";
import { DEFAULT_TOOL, TOOLS } from "./tools";

function fakeAdapter() {
  const sent: CanvasElement[][] = [];
  const adapter: SyncAdapter = {
    status: "saved",
    load: async () => [],
    sendElements: vi.fn((elements: CanvasElement[]) => {
      sent.push(elements);
    }),
    subscribeStatus: () => () => {},
    dispose: () => {},
  };
  return { adapter, sent };
}

function setup(initial: CanvasElement[] = []) {
  const { adapter, sent } = fakeAdapter();
  const store = createEditorStore(adapter);
  store.getState().hydrate(initial);
  return { store, adapter, sent };
}

describe("editor store defaults", () => {
  it("starts empty with the selection tool and an identity viewport", () => {
    const state = createEditorStore(fakeAdapter().adapter).getState();
    expect(state.elements.size).toBe(0);
    expect(state.selectedIds.size).toBe(0);
    expect(state.activeIds.size).toBe(0);
    expect(state.draft).toBeNull();
    expect(state.tool).toBe("selection");
    expect(state.viewport).toEqual({ x: 0, y: 0, scale: 1 });
    expect(state.currentStyle).toMatchObject({ strokeWidth: 2, opacity: 100 });
  });

  it("keeps every tool name in one constant", () => {
    expect(TOOLS).toContain(DEFAULT_TOOL);
    expect(new Set(TOOLS).size).toBe(TOOLS.length);
  });
});

describe("hydrate", () => {
  it("loads elements without bumping or sending them", () => {
    const a = createElement({ type: "rectangle" });
    const { store, adapter } = setup([a]);
    expect(store.getState().elements.get(a.id)).toBe(a);
    expect(adapter.sendElements).not.toHaveBeenCalled();
  });
});

describe("commit", () => {
  it("stores a new element unchanged at version 1", () => {
    const { store, sent } = setup();
    const a = createElement({ type: "rectangle" });
    store.getState().commit([a]);
    expect(store.getState().elements.get(a.id)).toEqual(a);
    expect(store.getState().elements.get(a.id)?.version).toBe(1);
    expect(sent).toEqual([[a]]);
  });

  it("bumps an existing element", () => {
    const a = createElement({ type: "rectangle" });
    const { store } = setup([a]);
    store.getState().commit([{ ...a, x: 50 }]);
    const stored = store.getState().elements.get(a.id);
    expect(stored).toMatchObject({ x: 50, version: 2 });
    expect(stored?.versionNonce).not.toBe(a.versionNonce);
  });

  it("bumps relative to the STORED version, not a stale input copy", () => {
    const a = createElement({ type: "rectangle" });
    const { store } = setup([{ ...a, version: 7 }]);
    const staleCopy = { ...a, version: 3, x: 80 };
    store.getState().commit([staleCopy]);
    expect(store.getState().elements.get(a.id)).toMatchObject({ x: 80, version: 8 });
  });

  it("bumps twice when the same element appears twice in one commit", () => {
    const a = createElement({ type: "rectangle" });
    const { store } = setup([a]);
    store.getState().commit([
      { ...a, x: 1 },
      { ...a, x: 2 },
    ]);
    expect(store.getState().elements.get(a.id)).toMatchObject({ x: 2, version: 3 });
  });

  it("writes to the store before sending, and sends exactly what was stored", () => {
    const a = createElement({ type: "rectangle" });
    const { store, adapter, sent } = setup([a]);
    vi.mocked(adapter.sendElements).mockImplementation((elements) => {
      expect(store.getState().elements.get(a.id)).toBe(elements[0]);
      sent.push(elements);
    });
    store.getState().commit([{ ...a, y: 9 }]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.[0]).toBe(store.getState().elements.get(a.id));
  });

  it("keeps a deleted element in the map as a tombstone", () => {
    const a = createElement({ type: "rectangle" });
    const { store } = setup([a]);
    store.getState().commit([{ ...a, isDeleted: true }]);
    const elements = store.getState().elements;
    expect(elements.size).toBe(1);
    expect(elements.get(a.id)).toMatchObject({ isDeleted: true, version: 2 });
  });

  it("replaces the Map so subscribers see a change", () => {
    const a = createElement({ type: "rectangle" });
    const { store } = setup([a]);
    const before = store.getState().elements;
    store.getState().commit([{ ...a, x: 5 }]);
    expect(store.getState().elements).not.toBe(before);
    expect(before.get(a.id)).toBe(a);
  });

  it("does not change the input elements", () => {
    const a = createElement({ type: "rectangle" });
    const { store } = setup([a]);
    const input = { ...a, x: 5 };
    const snapshot = { ...input };
    store.getState().commit([input]);
    expect(input).toEqual(snapshot);
  });

  it("does nothing for an empty commit", () => {
    const { store, adapter } = setup();
    const before = store.getState().elements;
    store.getState().commit([]);
    expect(store.getState().elements).toBe(before);
    expect(adapter.sendElements).not.toHaveBeenCalled();
  });
});

describe("setters", () => {
  it("update tool, viewport, selection, draft, activeIds and currentStyle", () => {
    const { store } = setup();
    const draft = createElement({ type: "ellipse" });
    const s = store.getState();
    s.setTool("rectangle");
    s.setViewport({ x: 10, y: -5, scale: 2 });
    s.setSelectedIds(new Set(["a"]));
    s.setDraft(draft);
    s.setActiveIds(new Set(["a"]));
    s.setCurrentStyle({ strokeColor: "#e03131" });
    const next = store.getState();
    expect(next.tool).toBe("rectangle");
    expect(next.viewport).toEqual({ x: 10, y: -5, scale: 2 });
    expect([...next.selectedIds]).toEqual(["a"]);
    expect(next.draft).toBe(draft);
    expect([...next.activeIds]).toEqual(["a"]);
    expect(next.currentStyle).toMatchObject({ strokeColor: "#e03131", strokeWidth: 2 });
  });
});
