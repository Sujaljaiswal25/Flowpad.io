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

describe("tool lock", () => {
  it("a single click selects the tool and clears the lock", () => {
    const { store } = setup();
    store.getState().lockTool("rectangle");
    store.getState().selectTool("ellipse");
    expect(store.getState()).toMatchObject({ tool: "ellipse", toolLocked: false });
  });

  it("click, click, double-click (the browser's event order) ends locked", () => {
    const { store } = setup();
    const s = store.getState();
    s.selectTool("diamond");
    s.selectTool("diamond");
    s.lockTool("diamond");
    expect(store.getState()).toMatchObject({ tool: "diamond", toolLocked: true });
  });

  it("toggleToolLock flips the lock and keeps the tool", () => {
    const { store } = setup();
    store.getState().selectTool("arrow");
    store.getState().toggleToolLock();
    expect(store.getState()).toMatchObject({ tool: "arrow", toolLocked: true });
    store.getState().toggleToolLock();
    expect(store.getState()).toMatchObject({ tool: "arrow", toolLocked: false });
  });

  it("resetTool goes back to select, unlocks and cancels a draft", () => {
    const { store } = setup();
    store.getState().lockTool("line");
    store.getState().beginDraft({ x: 0, y: 0 });
    store.getState().resetTool();
    expect(store.getState()).toMatchObject({ tool: "selection", toolLocked: false, draft: null });
  });
});

describe("drawing", () => {
  function drawRect(store: ReturnType<typeof setup>["store"], to = { x: 60, y: 40 }) {
    const s = store.getState();
    s.beginDraft({ x: 10, y: 10 });
    s.moveDraft(to, false);
    return store.getState().draft;
  }

  it("beginDraft does nothing unless a draw tool is active", () => {
    const { store } = setup();
    store.getState().beginDraft({ x: 0, y: 0 });
    expect(store.getState().draft).toBeNull();
  });

  it("the draft is not committed or sent while drawing", () => {
    const { store, adapter } = setup();
    store.getState().selectTool("rectangle");
    const draft = drawRect(store);
    expect(draft).toMatchObject({ type: "rectangle", x: 10, y: 10, width: 50, height: 30 });
    expect(store.getState().elements.size).toBe(0);
    expect(adapter.sendElements).not.toHaveBeenCalled();
  });

  it("moveDraft applies Shift (square)", () => {
    const { store } = setup();
    store.getState().selectTool("diamond");
    store.getState().beginDraft({ x: 0, y: 0 });
    store.getState().moveDraft({ x: 80, y: 30 }, true);
    expect(store.getState().draft).toMatchObject({ width: 80, height: 80 });
  });

  it("completeDraft commits, returns to select and selects the new element", () => {
    const { store, sent } = setup();
    store.getState().selectTool("rectangle");
    const draft = drawRect(store);
    store.getState().completeDraft();
    const state = store.getState();
    expect(state.draft).toBeNull();
    expect(state.elements.get(draft?.id ?? "")).toMatchObject({ version: 1, width: 50 });
    expect(sent).toHaveLength(1);
    expect(state.tool).toBe("selection");
    expect([...state.selectedIds]).toEqual([draft?.id]);
  });

  it("with a locked tool, keeps the tool and does not change the selection", () => {
    const { store } = setup();
    store.getState().lockTool("ellipse");
    store.getState().setSelectedIds(new Set(["previous"]));
    const draft = drawRect(store);
    store.getState().completeDraft();
    const state = store.getState();
    expect(state.elements.has(draft?.id ?? "")).toBe(true);
    expect(state).toMatchObject({ tool: "ellipse", toolLocked: true });
    expect([...state.selectedIds]).toEqual(["previous"]);
  });

  it("a shape under 3 px on screen is discarded and the tool stays", () => {
    const { store, adapter } = setup();
    store.getState().selectTool("rectangle");
    drawRect(store, { x: 12, y: 11 });
    store.getState().completeDraft();
    expect(store.getState()).toMatchObject({ draft: null, tool: "rectangle" });
    expect(store.getState().elements.size).toBe(0);
    expect(adapter.sendElements).not.toHaveBeenCalled();
  });

  it("measures the 3 px on screen, using the viewport scale", () => {
    const { store } = setup();
    store.getState().setViewport({ x: 0, y: 0, scale: 0.1 });
    store.getState().selectTool("rectangle");
    drawRect(store, { x: 30, y: 30 }); // 20 scene units = 2 px at 10%
    store.getState().completeDraft();
    expect(store.getState().elements.size).toBe(0);
  });

  it("cancelDraft discards the draft without committing", () => {
    const { store, adapter } = setup();
    store.getState().selectTool("arrow");
    drawRect(store);
    store.getState().cancelDraft();
    expect(store.getState()).toMatchObject({ draft: null, tool: "arrow" });
    expect(adapter.sendElements).not.toHaveBeenCalled();
  });
});
