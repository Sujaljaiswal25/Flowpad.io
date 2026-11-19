import {
  MAX_SCENE_ELEMENTS,
  MAX_TEXT_LENGTH,
  createElement,
  getElementBounds,
  linearPointsInScene,
  nearestOutlinePoint,
  parseScene,
  serializeScene,
} from "@repo/common";
import type { CanvasElement, ElementOfType } from "@repo/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TEXT_LINE_HEIGHT } from "../lib/fonts";
import { elementFromNodeTransform } from "../lib/transform";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { createEditorStore, moveOffset } from "./editor-store";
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
  const store = createEditorStore(adapter, { measureText: fakeMeasure });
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

describe("selection", () => {
  it("selectOnly, toggleSelected, setSelection and clearSelection", () => {
    const { store } = setup();
    const ids = () => [...store.getState().selectedIds].sort();
    store.getState().selectOnly("a");
    expect(ids()).toEqual(["a"]);
    store.getState().toggleSelected("b");
    expect(ids()).toEqual(["a", "b"]);
    store.getState().toggleSelected("a");
    expect(ids()).toEqual(["b"]);
    store.getState().setSelection(["c", "d"]);
    expect(ids()).toEqual(["c", "d"]);
    store.getState().clearSelection();
    expect(ids()).toEqual([]);
  });

  it("selectionBox is set and cleared", () => {
    const { store } = setup();
    const box = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    store.getState().setSelectionBox(box);
    expect(store.getState().selectionBox).toEqual(box);
    store.getState().setSelectionBox(null);
    expect(store.getState().selectionBox).toBeNull();
  });
});

describe("move", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function setupMove() {
    vi.useFakeTimers();
    const a = createElement({ type: "rectangle", id: "a", x: 10, y: 20, width: 50, height: 50 });
    const b = createElement({ type: "rectangle", id: "b", x: 100, y: 200, width: 50, height: 50 });
    return { ...setup([a, b]), a, b };
  }

  it("beginMove marks the ids active and saves copies of the originals", () => {
    const { store, a, b } = setupMove();
    store.getState().beginMove(["a", "b"]);
    const { move, activeIds } = store.getState();
    expect([...activeIds].sort()).toEqual(["a", "b"]);
    expect(move?.originals).toEqual([a, b]);
  });

  it("commits at once, then at most every 50 ms, then once more at the end", () => {
    const { store, sent } = setupMove();
    store.getState().beginMove(["a"]);
    store.getState().updateMove({ dx: 1, dy: 0 });
    expect(sent).toHaveLength(1);
    store.getState().updateMove({ dx: 2, dy: 0 });
    store.getState().updateMove({ dx: 3, dy: 0 });
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(50);
    expect(sent).toHaveLength(2);
    expect(sent[1]?.[0]).toMatchObject({ id: "a", x: 13 });
    store.getState().updateMove({ dx: 4, dy: 1 });
    store.getState().endMove();
    expect(sent).toHaveLength(3);
    expect(store.getState().elements.get("a")).toMatchObject({ x: 14, y: 21 });
    expect(store.getState().move).toBeNull();
    expect(store.getState().activeIds.size).toBe(0);
  });

  it("the render offset is what is not committed yet, so nothing jumps", () => {
    const { store } = setupMove();
    store.getState().beginMove(["a"]);
    store.getState().updateMove({ dx: 5, dy: 5 }); // committed at once
    store.getState().updateMove({ dx: 8, dy: 9 }); // pending
    const state = store.getState();
    expect(state.elements.get("a")).toMatchObject({ x: 15, y: 25 });
    expect(moveOffset(state)).toEqual({ dx: 3, dy: 4 });
  });

  it("many small moves end at exactly start + total distance (no drift)", () => {
    const { store } = setupMove();
    store.getState().beginMove(["a", "b"]);
    let total = 0;
    for (let i = 1; i <= 1000; i++) {
      total = i * 0.1; // the hook passes the total distance from the start point
      store.getState().updateMove({ dx: total, dy: -total / 3 });
      if (i % 7 === 0) vi.advanceTimersByTime(50);
    }
    store.getState().endMove();
    expect(store.getState().elements.get("a")).toMatchObject({ x: 10 + total, y: 20 - total / 3 });
    expect(store.getState().elements.get("b")).toMatchObject({
      x: 100 + total,
      y: 200 - total / 3,
    });
  });

  it("a move with no distance commits nothing", () => {
    const { store, sent } = setupMove();
    store.getState().beginMove(["a"]);
    store.getState().endMove();
    expect(sent).toHaveLength(0);
  });

  it("cancelMove before any commit just drops the move", () => {
    const { store, sent, a } = setupMove();
    store.getState().beginMove(["a"]);
    store.getState().cancelMove();
    expect(sent).toHaveLength(0);
    expect(store.getState().elements.get("a")).toBe(a);
    expect(store.getState().move).toBeNull();
    expect(store.getState().activeIds.size).toBe(0);
  });

  it("cancelMove after commits reverts to the start positions as new versions", () => {
    const { store, sent } = setupMove();
    store.getState().beginMove(["a", "b"]);
    store.getState().updateMove({ dx: 30, dy: 40 });
    const versionAfterMove = store.getState().elements.get("a")?.version ?? 0;
    store.getState().updateMove({ dx: 60, dy: 80 });
    store.getState().cancelMove();
    vi.advanceTimersByTime(200); // a pending throttled commit must not fire afterwards
    expect(store.getState().elements.get("a")).toMatchObject({ x: 10, y: 20 });
    expect(store.getState().elements.get("b")).toMatchObject({ x: 100, y: 200 });
    expect(store.getState().elements.get("a")?.version).toBe(versionAfterMove + 1);
    expect(
      sent
        .at(-1)
        ?.map((el) => el.id)
        .sort(),
    ).toEqual(["a", "b"]);
    expect(store.getState().move).toBeNull();
  });
});

describe("deleteSelected", () => {
  it("commits tombstones and clears selection, activeIds and move", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const b = createElement({ type: "ellipse", id: "b" });
    const { store, sent } = setup([a, b]);
    store.getState().setSelection(["a", "b"]);
    store.getState().setActiveIds(new Set(["a"]));
    store.getState().deleteSelected();
    const state = store.getState();
    expect(state.elements.get("a")).toMatchObject({ isDeleted: true, version: 2 });
    expect(state.elements.get("b")).toMatchObject({ isDeleted: true, version: 2 });
    expect(state.elements.size).toBe(2);
    expect(sent).toHaveLength(1);
    expect(state.selectedIds.size).toBe(0);
    expect(state.activeIds.size).toBe(0);
    expect(state.move).toBeNull();
  });

  it("does nothing during a move or without a selection", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const { store, sent } = setup([a]);
    store.getState().deleteSelected();
    store.getState().setSelection(["a"]);
    store.getState().beginMove(["a"]);
    store.getState().deleteSelected();
    expect(sent).toHaveLength(0);
    expect(store.getState().elements.get("a")?.isDeleted).toBe(false);
  });

  it("does nothing during a transform or an endpoint edit", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const l = createElement({
      type: "line",
      id: "l",
      width: 10,
      points: [
        [0, 0],
        [10, 0],
      ],
    });
    const { store, sent } = setup([a, l]);
    store.getState().setSelection(["a"]);
    store.getState().beginTransform(["a"]);
    store.getState().deleteSelected();
    store.getState().cancelTransform();
    store.getState().setSelection(["l"]);
    store.getState().beginPointEdit("l", 1);
    store.getState().deleteSelected();
    expect(sent).toHaveLength(0);
  });
});

describe("transform", () => {
  const a = createElement({ type: "rectangle", id: "a", x: 0, y: 0, width: 100, height: 50 });
  const b = createElement({ type: "ellipse", id: "b", x: 200, y: 0, width: 80, height: 80 });

  it("beginTransform marks the ids active and saves copies for undo", () => {
    const { store } = setup([a, b]);
    store.getState().beginTransform(["a", "b"]);
    const { transform, activeIds } = store.getState();
    expect([...activeIds].sort()).toEqual(["a", "b"]);
    expect(transform?.originals).toEqual([a, b]);
  });

  it("endTransform commits all elements once and clears the state", () => {
    const { store, sent } = setup([a, b]);
    store.getState().beginTransform(["a", "b"]);
    store.getState().endTransform([
      { ...a, width: 200 },
      { ...b, angle: 1 },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((el) => el.id)).toEqual(["a", "b"]);
    const state = store.getState();
    expect(state.elements.get("a")).toMatchObject({ width: 200, version: 2 });
    expect(state.elements.get("b")).toMatchObject({ angle: 1, version: 2 });
    expect(state.transform).toBeNull();
    expect(state.activeIds.size).toBe(0);
  });

  it("cancelTransform commits nothing", () => {
    const { store, sent } = setup([a]);
    store.getState().beginTransform(["a"]);
    store.getState().cancelTransform();
    expect(sent).toHaveLength(0);
    expect(store.getState().transform).toBeNull();
    expect(store.getState().activeIds.size).toBe(0);
  });
});

describe("endpoint edit", () => {
  const line = () =>
    createElement({
      type: "arrow",
      id: "l",
      x: 0,
      y: 0,
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
      endArrowhead: "arrow",
    });

  it("previews while dragging, then commits once with the new points", () => {
    const { store, sent } = setup([line()]);
    store.getState().beginPointEdit("l", 1);
    expect([...store.getState().activeIds]).toEqual(["l"]);
    store.getState().updatePointEdit({ x: 100, y: 60 }, false);
    store.getState().updatePointEdit({ x: 120, y: 80 }, false);
    expect(sent).toHaveLength(0);
    expect(store.getState().pointEdit?.preview).toMatchObject({ width: 120, height: 80 });
    store.getState().endPointEdit();
    expect(sent).toHaveLength(1);
    expect(store.getState().elements.get("l")).toMatchObject({
      x: 0,
      y: 0,
      width: 120,
      height: 80,
      angle: 0,
      version: 2,
      points: [
        [0, 0],
        [120, 80],
      ],
      endArrowhead: "arrow",
    });
    expect(store.getState().pointEdit).toBeNull();
    expect(store.getState().activeIds.size).toBe(0);
  });

  it("Shift snaps the dragged end to 15 degrees around the other end", () => {
    const { store } = setup([line()]);
    store.getState().beginPointEdit("l", 1);
    store.getState().updatePointEdit({ x: 100, y: 6 }, true);
    expect(store.getState().pointEdit?.preview.height).toBeCloseTo(0, 9);
  });

  it("an edit without movement or a cancel commits nothing", () => {
    const { store, sent } = setup([line()]);
    store.getState().beginPointEdit("l", 0);
    store.getState().endPointEdit();
    store.getState().beginPointEdit("l", 0);
    store.getState().updatePointEdit({ x: 50, y: 50 }, false);
    store.getState().cancelPointEdit();
    expect(sent).toHaveLength(0);
    expect(store.getState().pointEdit).toBeNull();
    expect(store.getState().activeIds.size).toBe(0);
  });

  it("ignores elements that are not lines or arrows", () => {
    const { store } = setup([createElement({ type: "rectangle", id: "r" })]);
    store.getState().beginPointEdit("r", 0);
    expect(store.getState().pointEdit).toBeNull();
  });
});

describe("applyStylePatch", () => {
  const a = createElement({ type: "rectangle", id: "a" });
  const b = createElement({ type: "ellipse", id: "b", strokeColor: "#e03131" });
  const line = createElement({
    type: "line",
    id: "l",
    width: 10,
    points: [
      [0, 0],
      [10, 0],
    ],
  });

  it("with a selection: one commit with only the changed elements", () => {
    const { store, sent } = setup([a, b]);
    store.getState().setSelection(["a", "b"]);
    store.getState().applyStylePatch({ strokeColor: "#e03131" });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((el) => el.id)).toEqual(["a"]);
    expect(store.getState().elements.get("a")).toMatchObject({
      strokeColor: "#e03131",
      version: 2,
    });
    expect(store.getState().elements.get("b")?.version).toBe(1);
  });

  it("with a selection: also sets that one field of currentStyle", () => {
    const { store } = setup([a]);
    store.getState().setSelection(["a"]);
    store.getState().applyStylePatch({ opacity: 40 });
    expect(store.getState().currentStyle).toMatchObject({ opacity: 40, strokeColor: "#1e1e1e" });
  });

  it("without a selection: only sets currentStyle, nothing is committed", () => {
    const { store, sent } = setup([a]);
    store.getState().applyStylePatch({ fillColor: "#ffc9c9", strokeStyle: "dashed" });
    expect(sent).toHaveLength(0);
    expect(store.getState().currentStyle).toMatchObject({
      fillColor: "#ffc9c9",
      strokeStyle: "dashed",
    });
  });

  it("new elements use the updated currentStyle", () => {
    const { store } = setup();
    store.getState().applyStylePatch({ strokeColor: "#1971c2", strokeWidth: 4 });
    store.getState().selectTool("rectangle");
    store.getState().beginDraft({ x: 0, y: 0 });
    store.getState().moveDraft({ x: 50, y: 50 }, false);
    expect(store.getState().draft).toMatchObject({ strokeColor: "#1971c2", strokeWidth: 4 });
  });

  it("corners and arrowheads: one commit and one undo step per change", () => {
    const arrow = createElement({
      type: "arrow",
      id: "ar",
      width: 10,
      points: [
        [0, 0],
        [10, 0],
      ],
      endArrowhead: "arrow",
    });
    const { store, sent } = setup([a, b, line, arrow]);
    store.getState().setSelection(["a", "b", "l", "ar"]);
    store.getState().applyStylePatch({ roundness: 10_000_000 });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((el) => el.id)).toEqual(["a"]);
    store.getState().applyStylePatch({ startArrowhead: "triangle", endArrowhead: null });
    expect(sent).toHaveLength(2);
    expect(sent[1]?.map((el) => el.id)).toEqual(["ar"]);
    expect(store.getState().elements.get("ar")).toMatchObject({
      startArrowhead: "triangle",
      endArrowhead: null,
    });
    expect(store.getState().currentStyle).toMatchObject({
      roundness: 10_000_000,
      startArrowhead: "triangle",
      endArrowhead: null,
    });
    store.getState().undo();
    // Back to the original copy, which had no start head at all (missing = none).
    expect(store.getState().elements.get("ar")).toMatchObject({ endArrowhead: "arrow" });
    expect(store.getState().elements.get("ar")).not.toHaveProperty("startArrowhead");
    expect(store.getState().elements.get("a")?.roundness).toBe(10_000_000);
    store.getState().undo();
    expect(store.getState().elements.get("a")?.roundness).toBeNull();
  });

  it("commits nothing when nothing changes, and ignores fields that do not apply", () => {
    const { store, sent } = setup([b, line]);
    store.getState().setSelection(["b", "l"]);
    store.getState().applyStylePatch({ strokeColor: "#e03131" }); // b already red; line changes
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((el) => el.id)).toEqual(["l"]);
    store.getState().applyStylePatch({ fillColor: "#e03131" }); // line has no fill; b changes
    expect(sent[1]?.map((el) => el.id)).toEqual(["b"]);
    store.getState().applyStylePatch({ fillColor: "#e03131" });
    expect(sent).toHaveLength(2);
  });

  it("ignores invalid values and does nothing during a move or transform", () => {
    const { store, sent } = setup([a]);
    store.getState().setSelection(["a"]);
    store.getState().applyStylePatch({ opacity: 500 });
    expect(store.getState().currentStyle.opacity).toBe(100);
    store.getState().beginMove(["a"]);
    store.getState().applyStylePatch({ strokeColor: "#2f9e44" });
    store.getState().endMove();
    store.getState().beginTransform(["a"]);
    store.getState().applyStylePatch({ strokeColor: "#2f9e44" });
    expect(sent).toHaveLength(0);
  });
});

describe("history", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const undoDepth = (store: ReturnType<typeof setup>["store"]) =>
    store.getState().history.undoStack.length;

  it("commit records an entry only with { history: true }, built from the committed versions", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    store.getState().commit([{ ...a, x: 5 }]);
    expect(undoDepth(store)).toBe(0);
    store.getState().commit([{ ...a, x: 10 }], { history: true });
    expect(undoDepth(store)).toBe(1);
    const entry = store.getState().history.undoStack[0];
    expect(entry?.before[0]).toMatchObject({ x: 5 });
    expect(entry?.after[0]).toBe(store.getState().elements.get("a"));
  });

  it("drawing then undo deletes the element and clears the selection; redo brings it back selected", () => {
    const { store } = setup();
    store.getState().selectTool("rectangle");
    store.getState().beginDraft({ x: 0, y: 0 });
    store.getState().moveDraft({ x: 50, y: 40 }, false);
    store.getState().completeDraft();
    const id = [...store.getState().selectedIds][0] ?? "";
    expect(undoDepth(store)).toBe(1);
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().elements.get(id)).toMatchObject({ isDeleted: true, version: 2 });
    expect(store.getState().selectedIds.size).toBe(0);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().elements.get(id)).toMatchObject({ isDeleted: false, version: 3 });
    expect([...store.getState().selectedIds]).toEqual([id]);
  });

  it("a move with many throttled commits is ONE entry; undo returns exactly to the start", () => {
    vi.useFakeTimers();
    const a = createElement({ type: "rectangle", id: "a", x: 10, y: 20 });
    const b = createElement({ type: "rectangle", id: "b", x: 100, y: 200 });
    const { store, sent } = setup([a, b]);
    store.getState().beginMove(["a", "b"]);
    for (let i = 1; i <= 30; i++) {
      store.getState().updateMove({ dx: i * 1.7, dy: -i });
      vi.advanceTimersByTime(20);
    }
    store.getState().endMove();
    expect(sent.length).toBeGreaterThan(3);
    expect(undoDepth(store)).toBe(1);
    store.getState().clearSelection();
    store.getState().undo();
    expect(store.getState().elements.get("a")).toMatchObject({ x: 10, y: 20 });
    expect(store.getState().elements.get("b")).toMatchObject({ x: 100, y: 200 });
    expect([...store.getState().selectedIds].sort()).toEqual(["a", "b"]);
  });

  it("an Escape-reverted move leaves no entry", () => {
    vi.useFakeTimers();
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    store.getState().beginMove(["a"]);
    store.getState().updateMove({ dx: 40, dy: 40 });
    vi.advanceTimersByTime(60);
    store.getState().cancelMove();
    expect(undoDepth(store)).toBe(0);
  });

  it("transform, endpoint edit, delete and a style change are one entry each", () => {
    const a = createElement({ type: "rectangle", id: "a", width: 100, height: 50 });
    const l = createElement({
      type: "line",
      id: "l",
      width: 10,
      points: [
        [0, 0],
        [10, 0],
      ],
    });
    const { store } = setup([a, l]);
    store.getState().beginTransform(["a"]);
    store.getState().endTransform([{ ...a, width: 200 }]);
    expect(undoDepth(store)).toBe(1);
    store.getState().beginPointEdit("l", 1);
    store.getState().updatePointEdit({ x: 40, y: 30 }, false);
    store.getState().endPointEdit();
    expect(undoDepth(store)).toBe(2);
    store.getState().setSelection(["a"]);
    store.getState().applyStylePatch({ strokeColor: "#e03131" });
    expect(undoDepth(store)).toBe(3);
    store.getState().deleteSelected();
    expect(undoDepth(store)).toBe(4);
    store.getState().undo();
    expect(store.getState().elements.get("a")).toMatchObject({
      isDeleted: false,
      strokeColor: "#e03131",
    });
    expect([...store.getState().selectedIds]).toEqual(["a"]);
    store.getState().undo();
    expect(store.getState().elements.get("a")?.strokeColor).toBe("#1e1e1e");
    store.getState().undo();
    expect(store.getState().elements.get("l")).toMatchObject({ width: 10, height: 0 });
    store.getState().undo();
    expect(store.getState().elements.get("a")?.width).toBe(100);
  });

  it("a history group (e.g. an opacity slider drag) records one entry, none if it ends where it began", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    store.getState().setSelection(["a"]);
    store.getState().beginHistoryGroup();
    for (const opacity of [90, 70, 50, 30]) store.getState().applyStylePatch({ opacity });
    store.getState().endHistoryGroup();
    expect(undoDepth(store)).toBe(1);
    expect(store.getState().history.undoStack[0]?.before[0]?.opacity).toBe(100);
    store.getState().beginHistoryGroup();
    store.getState().applyStylePatch({ opacity: 60 });
    store.getState().applyStylePatch({ opacity: 30 });
    store.getState().endHistoryGroup();
    expect(undoDepth(store)).toBe(1);
  });

  it("a new action after an undo clears the redo stack", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    store.getState().commit([{ ...a, x: 10 }], { history: true });
    store.getState().undo();
    expect(store.getState().history.redoStack).toHaveLength(1);
    store.getState().commit([{ ...store.getState().elements.get("a")!, y: 7 }], { history: true });
    expect(store.getState().history.redoStack).toHaveLength(0);
    expect(store.getState().redo()).toBe(false);
  });

  it("undo and redo do not record entries themselves; versions only grow", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    store.getState().commit([{ ...a, x: 10 }], { history: true });
    let last = store.getState().elements.get("a")?.version ?? 0;
    for (let i = 0; i < 5; i++) {
      store.getState().undo();
      expect(undoDepth(store)).toBe(0);
      const v1 = store.getState().elements.get("a")?.version ?? 0;
      expect(v1).toBe(last + 1);
      store.getState().redo();
      const v2 = store.getState().elements.get("a")?.version ?? 0;
      expect(v2).toBe(v1 + 1);
      last = v2;
    }
    expect(store.getState().elements.get("a")?.x).toBe(10);
  });

  it("undo and redo are ignored during a gesture or an open history group", () => {
    vi.useFakeTimers();
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    store.getState().commit([{ ...a, x: 10 }], { history: true });
    store.getState().beginMove(["a"]);
    expect(store.getState().undo()).toBe(false);
    store.getState().endMove();
    store.getState().beginHistoryGroup();
    expect(store.getState().undo()).toBe(false);
    store.getState().endHistoryGroup();
    store.getState().selectTool("ellipse");
    store.getState().beginDraft({ x: 0, y: 0 });
    expect(store.getState().undo()).toBe(false);
    store.getState().cancelDraft();
    expect(store.getState().undo()).toBe(true);
  });

  it("keeps at most 100 entries", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    for (let i = 1; i <= 110; i++) {
      store
        .getState()
        .commit([{ ...store.getState().elements.get("a")!, x: i }], { history: true });
    }
    expect(undoDepth(store)).toBe(100);
  });
});

describe("clipboard, duplicate, layer order and groups", () => {
  const rectAt = (id: string, x: number, z: number, extra = {}) =>
    createElement({ type: "rectangle", id, x, y: 0, width: 50, height: 50, zIndex: z, ...extra });
  const undoDepth = (store: ReturnType<typeof setup>["store"]) =>
    store.getState().history.undoStack.length;

  it("pasteIntoScene adds new elements on top as one undo step and selects them", () => {
    const a = rectAt("a", 0, 1);
    const { store, sent } = setup([a]);
    store.getState().selectTool("ellipse");
    expect(store.getState().pasteIntoScene([a], { x: 10, y: 10 })).toBe(true);
    const ids = [...store.getState().selectedIds];
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe("a");
    expect(store.getState().elements.get(ids[0] ?? "")).toMatchObject({
      x: 10,
      y: 10,
      version: 1,
      zIndex: 2,
    });
    expect(store.getState().tool).toBe("selection");
    expect(sent).toHaveLength(1);
    expect(undoDepth(store)).toBe(1);
    store.getState().undo();
    expect(store.getState().elements.get(ids[0] ?? "")?.isDeleted).toBe(true);
  });

  it("duplicateSelected copies the selection (whole groups) 10 screen px away", () => {
    const a = rectAt("a", 0, 1, { groupIds: ["g"] });
    const b = rectAt("b", 100, 2, { groupIds: ["g"] });
    const { store } = setup([a, b]);
    store.getState().setViewport({ x: 0, y: 0, scale: 2 });
    store.getState().setSelection(["a"]);
    expect(store.getState().duplicateSelected()).toBe(true);
    const copies = [...store.getState().selectedIds].map((id) => store.getState().elements.get(id));
    expect(copies.map((el) => el?.x).sort((p, q) => (p ?? 0) - (q ?? 0))).toEqual([5, 105]);
    expect(new Set(copies.map((el) => el?.groupIds[0])).size).toBe(1);
    expect(copies[0]?.groupIds[0]).not.toBe("g");
    expect(undoDepth(store)).toBe(1);
  });

  it("copySelection returns the selected live elements, grown to whole groups", () => {
    const a = rectAt("a", 0, 1, { groupIds: ["g"] });
    const b = rectAt("b", 100, 2, { groupIds: ["g"] });
    const c = rectAt("c", 200, 3);
    const { store } = setup([a, b, c]);
    store.getState().setSelection(["a"]);
    expect(
      store
        .getState()
        .copySelection()
        .map((el) => el.id)
        .sort(),
    ).toEqual(["a", "b"]);
    store.getState().clearSelection();
    expect(store.getState().copySelection()).toEqual([]);
  });

  it("reorderSelected commits only the moved elements as one undo step", () => {
    const { store, sent } = setup([rectAt("a", 0, 1), rectAt("b", 0, 2), rectAt("c", 0, 3)]);
    store.getState().setSelection(["a"]);
    expect(store.getState().reorderSelected("front")).toBe(true);
    expect(sent[0]?.map((el) => el.id)).toEqual(["a"]);
    expect(store.getState().elements.get("a")?.zIndex).toBeGreaterThan(3);
    expect(undoDepth(store)).toBe(1);
    expect(store.getState().reorderSelected("front")).toBe(false);
    store.getState().undo();
    expect(store.getState().elements.get("a")?.zIndex).toBe(1);
  });

  it("groupSelected and ungroupSelected are one undo step each and keep the selection", () => {
    const { store } = setup([rectAt("a", 0, 1), rectAt("b", 0, 2)]);
    store.getState().setSelection(["a", "b"]);
    expect(store.getState().groupSelected()).toBe(true);
    const g = store.getState().elements.get("a")?.groupIds[0];
    expect(g).toBeTruthy();
    expect(store.getState().elements.get("b")?.groupIds).toEqual([g]);
    expect([...store.getState().selectedIds].sort()).toEqual(["a", "b"]);
    expect(store.getState().ungroupSelected()).toBe(true);
    expect(store.getState().elements.get("a")?.groupIds).toEqual([]);
    expect(undoDepth(store)).toBe(2);
    store.getState().undo();
    expect(store.getState().elements.get("a")?.groupIds).toEqual([g]);
  });

  it("group needs two elements; nothing acts during a gesture", () => {
    const { store } = setup([rectAt("a", 0, 1), rectAt("b", 0, 2)]);
    store.getState().setSelection(["a"]);
    expect(store.getState().groupSelected()).toBe(false);
    store.getState().setSelection(["a", "b"]);
    store.getState().beginTransform(["a"]);
    expect(store.getState().groupSelected()).toBe(false);
    expect(store.getState().reorderSelected("back")).toBe(false);
    expect(store.getState().duplicateSelected()).toBe(false);
    expect(store.getState().pasteIntoScene([rectAt("z", 0, 1)], { x: 0, y: 0 })).toBe(false);
  });
});

describe("Alt-drag duplicate", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const rectAt = (id: string, x: number, z: number, extra = {}) =>
    createElement({ type: "rectangle", id, x, y: 0, width: 50, height: 50, zIndex: z, ...extra });
  const undoDepth = (store: ReturnType<typeof setup>["store"]) =>
    store.getState().history.undoStack.length;
  const live = (store: ReturnType<typeof setup>["store"]) =>
    [...store.getState().elements.values()].filter((el) => !el.isDeleted);

  it("an element created and tombstoned inside one history group leaves no history entry", () => {
    const { store } = setup();
    const created = rectAt("n", 0, 1);
    store.getState().beginHistoryGroup();
    store.getState().commit([created], { history: true });
    store
      .getState()
      .commit([{ ...store.getState().elements.get("n")!, isDeleted: true }], { history: true });
    store.getState().endHistoryGroup();
    expect(undoDepth(store)).toBe(0);
  });

  it("beginMove with duplicate creates copies on top, selects and moves them; originals untouched", () => {
    vi.useFakeTimers();
    const a = rectAt("a", 10, 1);
    const b = rectAt("b", 100, 2);
    const { store } = setup([a, b]);
    store.getState().setSelection(["a"]);
    store.getState().beginMove(["a"], { duplicate: true });
    const dupId = [...store.getState().selectedIds][0] ?? "";
    expect(dupId).not.toBe("a");
    expect(store.getState().move?.duplicatedIds).toEqual([dupId]);
    expect([...store.getState().activeIds]).toEqual([dupId]);
    expect(store.getState().elements.get(dupId)).toMatchObject({ x: 10, version: 1, zIndex: 3 });
    store.getState().updateMove({ dx: 40, dy: 5 });
    vi.advanceTimersByTime(60);
    store.getState().updateMove({ dx: 70, dy: 9 });
    store.getState().endMove();
    expect(store.getState().elements.get(dupId)).toMatchObject({ x: 80, y: 9 });
    expect(store.getState().elements.get("a")).toBe(a);
    expect([...store.getState().selectedIds]).toEqual([dupId]);
  });

  it("creation plus the whole drag is ONE undo step; undo removes the duplicates", () => {
    vi.useFakeTimers();
    const { store } = setup([rectAt("a", 10, 1)]);
    store.getState().setSelection(["a"]);
    store.getState().beginMove(["a"], { duplicate: true });
    for (let i = 1; i <= 10; i++) {
      store.getState().updateMove({ dx: i * 5, dy: 0 });
      vi.advanceTimersByTime(30);
    }
    store.getState().endMove();
    expect(undoDepth(store)).toBe(1);
    expect(live(store)).toHaveLength(2);
    store.getState().undo();
    expect(live(store).map((el) => el.id)).toEqual(["a"]);
  });

  it("a duplicate released where it started still exists (the threshold was passed)", () => {
    const { store } = setup([rectAt("a", 10, 1)]);
    store.getState().setSelection(["a"]);
    store.getState().beginMove(["a"], { duplicate: true });
    store.getState().endMove();
    expect(live(store)).toHaveLength(2);
    expect(undoDepth(store)).toBe(1);
  });

  it("cancelMove removes the duplicates, restores the selection and records no history", () => {
    vi.useFakeTimers();
    const { store, sent } = setup([rectAt("a", 10, 1)]);
    store.getState().setSelection(["a"]);
    store.getState().beginMove(["a"], { duplicate: true });
    const dupId = [...store.getState().selectedIds][0] ?? "";
    store.getState().updateMove({ dx: 30, dy: 0 });
    vi.advanceTimersByTime(60);
    store.getState().cancelMove();
    expect(store.getState().elements.get(dupId)?.isDeleted).toBe(true);
    expect(sent.at(-1)?.[0]).toMatchObject({ id: dupId, isDeleted: true });
    expect(live(store).map((el) => el.id)).toEqual(["a"]);
    expect([...store.getState().selectedIds]).toEqual(["a"]);
    expect(undoDepth(store)).toBe(0);
    expect(store.getState().move).toBeNull();
    expect(store.getState().activeIds.size).toBe(0);
  });

  it("duplicates whole groups with new group ids and remaps arrow bindings", () => {
    const g1 = rectAt("g1", 0, 1, { groupIds: ["g"] });
    const g2 = rectAt("g2", 100, 2, { groupIds: ["g"] });
    const arrow = createElement({
      type: "arrow",
      id: "arr",
      zIndex: 3,
      width: 50,
      points: [
        [0, 0],
        [50, 0],
      ],
      startBinding: { elementId: "g1", anchor: [1, 0.5] },
      groupIds: ["g"],
    });
    const { store } = setup([g1, g2, arrow]);
    store.getState().setSelection(["g1", "g2", "arr"]);
    store.getState().beginMove(["g1", "g2", "arr"], { duplicate: true });
    store.getState().endMove();
    const dups = [...store.getState().selectedIds].map((id) => store.getState().elements.get(id)!);
    expect(dups).toHaveLength(3);
    const groups = new Set(dups.map((el) => el.groupIds[0]));
    expect(groups.size).toBe(1);
    expect(groups.has("g")).toBe(false);
    const dupArrow = dups.find((el) => el.type === "arrow");
    const dupG1 = dups.find((el) => el.type === "rectangle" && el.x === 0);
    expect(dupArrow?.type === "arrow" && dupArrow.startBinding?.elementId).toBe(dupG1?.id);
  });

  it("never duplicates locked elements", () => {
    const { store } = setup([rectAt("a", 0, 1), rectAt("k", 100, 2, { locked: true })]);
    store.getState().setSelection(["a", "k"]);
    store.getState().beginMove(["a", "k"], { duplicate: true });
    store.getState().endMove();
    expect(live(store)).toHaveLength(3);
    expect(live(store).filter((el) => el.locked)).toHaveLength(1);
  });

  it("does nothing during another gesture", () => {
    const { store } = setup([rectAt("a", 0, 1)]);
    store.getState().setSelection(["a"]);
    store.getState().beginTransform(["a"]);
    store.getState().beginMove(["a"], { duplicate: true });
    expect(live(store)).toHaveLength(1);
    expect(store.getState().move).toBeNull();
  });
});

describe("text editing", () => {
  const LINE = 20 * TEXT_LINE_HEIGHT;
  const undoCount = (store: ReturnType<typeof setup>["store"]) =>
    store.getState().history.undoStack.length;
  const textEl = (input: Partial<ElementOfType<"text">> = {}): CanvasElement =>
    createElement({
      type: "text",
      id: "t",
      x: 100,
      y: 100,
      width: 40,
      height: LINE,
      text: "abcd",
      fontSize: 20,
      ...input,
    });
  const box = createElement({ type: "rectangle", id: "box", width: 116, height: 66 });

  it("createText opens an edit for a new element that is not in the store yet", () => {
    const { store, sent } = setup();
    store.getState().selectTool("text");
    expect(store.getState().createText({ x: 10, y: 50 })).toBe(true);
    const edit = store.getState().textEdit;
    expect(edit).toMatchObject({ isNew: true, text: "" });
    expect(edit?.element).toMatchObject({ type: "text", x: 10, y: 50 - LINE / 2 });
    expect(store.getState().elements.size).toBe(0);
    expect(store.getState().activeIds).toEqual(new Set([edit?.id]));
    expect(sent).toHaveLength(0);
  });

  it("saving new text commits it once as ONE undo step, selects it, back to select", () => {
    const { store, sent } = setup();
    store.getState().selectTool("text");
    store.getState().createText({ x: 10, y: 50 });
    const id = store.getState().textEdit?.id as string;
    store.getState().updateTextEdit("hello");
    store.getState().endTextEdit();
    expect(store.getState().textEdit).toBeNull();
    expect(store.getState().elements.get(id)).toMatchObject({
      text: "hello",
      width: 50,
      height: LINE,
      x: 10,
      version: 1,
    });
    expect(sent).toHaveLength(1);
    expect(undoCount(store)).toBe(1);
    expect(store.getState().selectedIds).toEqual(new Set([id]));
    expect(store.getState().activeIds.size).toBe(0);
    expect(store.getState().tool).toBe("selection");
    store.getState().undo();
    expect(store.getState().elements.get(id)?.isDeleted).toBe(true);
  });

  it("a locked text tool stays active after saving", () => {
    const { store } = setup();
    store.getState().lockTool("text");
    store.getState().createText({ x: 0, y: 0 });
    store.getState().updateTextEdit("a");
    store.getState().endTextEdit();
    expect(store.getState().tool).toBe("text");
  });

  it.each(["", "   ", "\n\t "])(
    "new text saved as %j is discarded: no commit, no history",
    (text) => {
      const { store, sent } = setup();
      store.getState().selectTool("text");
      store.getState().createText({ x: 0, y: 0 });
      store.getState().updateTextEdit(text);
      store.getState().endTextEdit();
      expect(store.getState().elements.size).toBe(0);
      expect(sent).toHaveLength(0);
      expect(undoCount(store)).toBe(0);
      expect(store.getState().selectedIds.size).toBe(0);
      expect(store.getState().tool).toBe("selection");
    },
  );

  it("editing a text element resizes it to fit; undo restores text and size", () => {
    const { store } = setup([textEl()]);
    expect(store.getState().editText("t")).toBe(true);
    expect(store.getState().textEdit).toMatchObject({ id: "t", isNew: false, text: "abcd" });
    expect(store.getState().selectedIds).toEqual(new Set(["t"]));
    store.getState().updateTextEdit("abcd\nefghijkl");
    store.getState().endTextEdit();
    expect(store.getState().elements.get("t")).toMatchObject({
      text: "abcd\nefghijkl",
      width: 80,
      height: 2 * LINE,
      version: 2,
    });
    expect(undoCount(store)).toBe(1);
    store.getState().undo();
    expect(store.getState().elements.get("t")).toMatchObject({ text: "abcd", width: 40 });
  });

  it("saving unchanged text commits nothing and records no history", () => {
    const { store, sent } = setup([textEl()]);
    store.getState().editText("t");
    store.getState().endTextEdit();
    expect(sent).toHaveLength(0);
    expect(undoCount(store)).toBe(0);
    expect(store.getState().selectedIds).toEqual(new Set(["t"]));
  });

  it("an emptied text element is deleted as one undo step", () => {
    const { store } = setup([textEl()]);
    store.getState().editText("t");
    store.getState().updateTextEdit("  ");
    store.getState().endTextEdit();
    expect(store.getState().elements.get("t")?.isDeleted).toBe(true);
    expect(store.getState().selectedIds.size).toBe(0);
    expect(undoCount(store)).toBe(1);
    store.getState().undo();
    expect(store.getState().elements.get("t")).toMatchObject({ isDeleted: false, text: "abcd" });
  });

  it("a shape keeps its size; emptied, it loses its text", () => {
    const { store } = setup([box]);
    store.getState().editText("box");
    store.getState().updateTextEdit("a long text that wraps over several lines");
    store.getState().endTextEdit();
    expect(store.getState().elements.get("box")).toMatchObject({
      text: "a long text that wraps over several lines",
      width: 116,
      height: 66,
    });
    store.getState().editText("box");
    store.getState().updateTextEdit("");
    store.getState().endTextEdit();
    const after = store.getState().elements.get("box");
    expect(after && "text" in after).toBe(false);
    expect(after?.isDeleted).toBe(false);
    expect(undoCount(store)).toBe(2);
  });

  it("an arrow gets a label and keeps its points", () => {
    const arrow = createElement({
      type: "arrow",
      id: "ar",
      width: 100,
      points: [
        [0, 0],
        [100, 0],
      ],
    });
    const { store } = setup([arrow]);
    store.getState().editText("ar");
    store.getState().updateTextEdit("yes");
    store.getState().endTextEdit();
    expect(store.getState().elements.get("ar")).toMatchObject({
      text: "yes",
      points: arrow.points,
      width: 100,
    });
  });

  it("a second save (Escape, then the blur it causes) does nothing", () => {
    const { store, sent } = setup([textEl()]);
    store.getState().editText("t");
    store.getState().updateTextEdit("changed");
    store.getState().endTextEdit(); // Escape
    store.getState().endTextEdit(); // blur
    expect(sent).toHaveLength(1);
    expect(undoCount(store)).toBe(1);
    expect(store.getState().elements.get("t")?.version).toBe(2);
  });

  it("new text saved twice (Escape, then blur) is committed once", () => {
    const { store, sent } = setup();
    store.getState().createText({ x: 0, y: 0 });
    store.getState().updateTextEdit("once");
    store.getState().endTextEdit();
    store.getState().endTextEdit();
    expect(sent).toHaveLength(1);
    expect(undoCount(store)).toBe(1);
    expect([...store.getState().elements.values()][0]?.version).toBe(1);
  });

  it("caps the typed text at MAX_TEXT_LENGTH characters", () => {
    const { store } = setup([box]);
    store.getState().editText("box");
    store.getState().updateTextEdit("x".repeat(MAX_TEXT_LENGTH + 5));
    expect(store.getState().textEdit?.text).toHaveLength(MAX_TEXT_LENGTH);
  });

  it("refuses lines, locked, deleted and unknown elements", () => {
    const line = createElement({ type: "line", id: "l" });
    const { store } = setup([
      line,
      { ...box, id: "locked", locked: true },
      { ...box, id: "gone", isDeleted: true },
    ]);
    for (const id of ["l", "locked", "gone", "missing"]) {
      expect(store.getState().editText(id)).toBe(false);
    }
    expect(store.getState().textEdit).toBeNull();
  });

  it("is ignored during another gesture, and blocks undo and paste while open", () => {
    const { store } = setup([box, textEl()]);
    store.getState().beginMove(["box"]);
    expect(store.getState().editText("t")).toBe(false);
    expect(store.getState().createText({ x: 0, y: 0 })).toBe(false);
    store.getState().endMove();

    store.getState().setSelection(["box"]);
    store.getState().deleteSelected();
    store.getState().editText("t");
    expect(store.getState().undo()).toBe(false);
    expect(store.getState().pasteIntoScene([box], { x: 0, y: 0 })).toBe(false);
    expect(store.getState().editText("t")).toBe(false); // already editing
    store.getState().endTextEdit();
    expect(store.getState().undo()).toBe(true);
  });

  it("an element deleted while it was edited is not brought back", () => {
    const { store } = setup([textEl()]);
    store.getState().editText("t");
    store.getState().updateTextEdit("new text");
    store.getState().commit([{ ...textEl(), isDeleted: true }]);
    store.getState().endTextEdit();
    expect(store.getState().elements.get("t")?.isDeleted).toBe(true);
  });

  it("a style change while editing an existing element is kept by the save", () => {
    const { store } = setup([box]);
    store.getState().editText("box");
    store.getState().applyStylePatch({ fontSize: 36 });
    store.getState().updateTextEdit("hi");
    store.getState().endTextEdit();
    expect(store.getState().elements.get("box")).toMatchObject({ text: "hi", fontSize: 36 });
  });

  it("a style change while typing new text applies to the new text", () => {
    const { store } = setup();
    store.getState().createText({ x: 0, y: 0 });
    store.getState().applyStylePatch({ strokeColor: "#e03131", fontSize: 36 });
    expect(store.getState().textEdit?.element).toMatchObject({
      strokeColor: "#e03131",
      fontSize: 36,
    });
    store.getState().updateTextEdit("ab");
    store.getState().endTextEdit();
    const saved = [...store.getState().elements.values()][0];
    expect(saved).toMatchObject({ strokeColor: "#e03131", fontSize: 36, width: 36 });
  });

  it("a font change re-measures text elements with the real measurement", () => {
    const { store } = setup([textEl({ textAlign: "right" })]);
    store.getState().setSelection(["t"]);
    store.getState().applyStylePatch({ fontFamily: "ui-monospace, monospace" });
    // 4 characters at 0.6 x 20 px; the right edge (x 140) is kept.
    expect(store.getState().elements.get("t")).toMatchObject({ width: 48, x: 92, height: LINE });
    store.getState().applyStylePatch({ fontSize: 40 });
    expect(store.getState().elements.get("t")).toMatchObject({
      width: 96,
      height: 40 * TEXT_LINE_HEIGHT,
      x: 44,
      y: 100,
    });
  });
});

describe("arrow binding", () => {
  // Two boxes 200 apart and an arrow bound to both (right edge of s to left edge of t).
  const s = createElement({
    type: "rectangle",
    id: "s",
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    zIndex: 1,
  });
  const t = createElement({
    type: "rectangle",
    id: "t",
    x: 300,
    y: 0,
    width: 100,
    height: 100,
    zIndex: 2,
  });
  const a = createElement({
    type: "arrow",
    id: "a",
    x: 100,
    y: 50,
    width: 200,
    height: 0,
    points: [
      [0, 0],
      [200, 0],
    ],
    endArrowhead: "arrow",
    startBinding: { elementId: "s", anchor: [1, 0.5] },
    endBinding: { elementId: "t", anchor: [0, 0.5] },
    zIndex: 3,
  });
  type Arrow = ElementOfType<"arrow">;
  const arrowOf = (store: ReturnType<typeof setup>["store"], id = "a") =>
    store.getState().elements.get(id) as Arrow;
  const ends = (el: Arrow) => linearPointsInScene(el);
  const near = (p: { x: number; y: number } | undefined, x: number, y: number) => {
    expect(p?.x).toBeCloseTo(x, 6);
    expect(p?.y).toBeCloseTo(y, 6);
  };
  const undoDepth = (store: ReturnType<typeof setup>["store"]) =>
    store.getState().history.undoStack.length;

  it("moving a shape moves its bound arrows in the SAME commit and undo step", () => {
    const { store, sent } = setup([s, t, a]);
    store.getState().beginMove(["s"]);
    store.getState().updateMove({ dx: 0, dy: 40 });
    store.getState().endMove();
    for (const batch of sent) expect(batch.map((el) => el.id).sort()).toEqual(["a", "s"]);
    near(ends(arrowOf(store))[0], 100, 90);
    near(ends(arrowOf(store))[1], 300, 50);
    expect(arrowOf(store).version).toBeGreaterThan(1);
    expect(arrowOf(store).startBinding?.elementId).toBe("s");
    expect(undoDepth(store)).toBe(1);
    store.getState().undo();
    near(ends(arrowOf(store))[0], 100, 50);
    expect(store.getState().elements.get("s")?.y).toBe(0);
  });

  it("beginMove marks the bound arrows active (remote edits wait)", () => {
    const { store } = setup([s, t, a]);
    store.getState().beginMove(["s"]);
    expect([...store.getState().activeIds].sort()).toEqual(["a", "s"]);
    expect(store.getState().move?.boundArrowIds).toEqual(["a"]);
  });

  it("an arrow moved by itself loses its bindings", () => {
    const { store } = setup([s, t, a]);
    store.getState().beginMove(["a"]);
    store.getState().updateMove({ dx: 0, dy: 200 });
    store.getState().endMove();
    expect(arrowOf(store)).toMatchObject({ startBinding: null, endBinding: null, y: 250 });
  });

  it("an arrow moved together with its shapes keeps its bindings", () => {
    const { store } = setup([s, t, a]);
    store.getState().beginMove(["s", "t", "a"]);
    store.getState().updateMove({ dx: 10, dy: 10 });
    store.getState().endMove();
    expect(arrowOf(store).startBinding?.elementId).toBe("s");
    expect(arrowOf(store).endBinding?.elementId).toBe("t");
    near(ends(arrowOf(store))[0], 110, 60);
  });

  it("deleting a bound shape clears the binding in the same commit; undo restores it", () => {
    const { store, sent } = setup([s, t, a]);
    store.getState().setSelection(["s"]);
    store.getState().deleteSelected();
    expect(
      sent
        .at(-1)
        ?.map((el) => el.id)
        .sort(),
    ).toEqual(["a", "s"]);
    expect(arrowOf(store)).toMatchObject({ isDeleted: false, startBinding: null });
    expect(arrowOf(store).endBinding?.elementId).toBe("t");
    expect(arrowOf(store).points).toEqual(a.points);
    expect(undoDepth(store)).toBe(1);
    store.getState().undo();
    expect(arrowOf(store).startBinding?.elementId).toBe("s");
  });

  it("resizing a shape moves the arrow end onto the new outline", () => {
    const { store } = setup([s, t, a]);
    store.getState().beginTransform(["s"]);
    expect([...store.getState().activeIds].sort()).toEqual(["a", "s"]);
    store.getState().endTransform([{ ...s, width: 150 }]);
    near(ends(arrowOf(store))[0], 150, 50);
  });

  it("transforming an arrow without its shapes clears its bindings", () => {
    const { store } = setup([s, t, a]);
    store.getState().beginTransform(["a"]);
    store.getState().endTransform([{ ...a, y: 70 }]);
    expect(arrowOf(store)).toMatchObject({ startBinding: null, endBinding: null, y: 70 });
  });

  it("resizing and rotating a multi-selection with a box and its arrow keeps the arrow bound", () => {
    // What Konva does to each node: scale (2, 1.5) around the origin, then rotate 30 degrees.
    const angle = Math.PI / 6;
    const world = (p: { x: number; y: number }) => {
      const x = p.x * 2;
      const y = p.y * 1.5;
      return {
        x: x * Math.cos(angle) - y * Math.sin(angle),
        y: x * Math.sin(angle) + y * Math.cos(angle),
      };
    };
    const nodeFor = (el: CanvasElement) => ({
      ...world({ x: el.x + el.width / 2, y: el.y + el.height / 2 }),
      scaleX: 2,
      scaleY: 1.5,
      rotation: 30,
    });
    const { store } = setup([s, t, a]);
    store.getState().beginTransform(["s", "a"]);
    store
      .getState()
      .endTransform([
        elementFromNodeTransform(s, nodeFor(s)),
        elementFromNodeTransform(a, nodeFor(a)),
      ]);
    const box = store.getState().elements.get("s") as ElementOfType<"rectangle">;
    const arrow = arrowOf(store);
    expect(arrow.startBinding?.elementId).toBe("s");
    const start = ends(arrow)[0];
    // On the transformed outline, exactly where Konva put the old end.
    expect(nearestOutlinePoint(box, start as { x: number; y: number }).distance).toBeCloseTo(0, 6);
    const expected = world({ x: 100, y: 50 });
    near(start, expected.x, expected.y);
    // The end was bound to t, which did not transform with it.
    expect(arrow.endBinding).toBeNull();
  });

  describe("drawing an arrow", () => {
    it("binds both ends near outlines and snaps them onto the outlines", () => {
      const { store } = setup([s, t]);
      store.getState().selectTool("arrow");
      store.getState().beginDraft({ x: 104, y: 50 });
      store.getState().moveDraft({ x: 293, y: 52 }, false);
      expect(store.getState().draft).toMatchObject({
        startBinding: { elementId: "s" },
        endBinding: { elementId: "t" },
      });
      store.getState().completeDraft();
      const drawn = [...store.getState().elements.values()].find(
        (el) => el.type === "arrow",
      ) as Arrow;
      expect(drawn.startBinding).toEqual({ elementId: "s", anchor: [1, 0.5] });
      expect(drawn.endBinding?.elementId).toBe("t");
      near(ends(drawn)[0], 100, 50);
      near(ends(drawn)[1], 300, 52);
    });

    it("released elsewhere: no end binding", () => {
      const { store } = setup([s, t]);
      store.getState().selectTool("arrow");
      store.getState().beginDraft({ x: 104, y: 50 });
      store.getState().moveDraft({ x: 293, y: 52 }, false);
      store.getState().moveDraft({ x: 200, y: 250 }, false);
      expect(store.getState().draft).toMatchObject({ endBinding: null });
    });

    it("binding beats the Shift angle snap", () => {
      const { store } = setup([s, t]);
      store.getState().selectTool("arrow");
      store.getState().beginDraft({ x: 104, y: 50 });
      store.getState().moveDraft({ x: 295, y: 80 }, true);
      near(ends(store.getState().draft as Arrow)[1], 300, 80);
    });

    it("Ctrl/Cmd (bind: false) disables binding", () => {
      const { store } = setup([s, t]);
      store.getState().selectTool("arrow");
      store.getState().beginDraft({ x: 104, y: 50 }, { bind: false });
      store.getState().moveDraft({ x: 293, y: 52 }, false, false);
      const draft = store.getState().draft as Arrow;
      expect(draft.startBinding ?? null).toBeNull();
      expect(draft.endBinding ?? null).toBeNull();
      near(ends(draft)[0], 104, 50);
    });

    it("lines never bind", () => {
      const { store } = setup([s, t]);
      store.getState().selectTool("line");
      store.getState().beginDraft({ x: 104, y: 50 });
      store.getState().moveDraft({ x: 293, y: 52 }, false);
      const draft = store.getState().draft as ElementOfType<"line">;
      expect(draft.startBinding ?? null).toBeNull();
      expect(draft.endBinding ?? null).toBeNull();
    });
  });

  describe("editing an arrow endpoint", () => {
    it("released elsewhere: that end is unbound, the other end stays bound", () => {
      const { store } = setup([s, t, a]);
      store.getState().beginPointEdit("a", 1);
      store.getState().updatePointEdit({ x: 200, y: 250 }, false);
      store.getState().endPointEdit();
      expect(arrowOf(store).endBinding).toBeNull();
      expect(arrowOf(store).startBinding?.elementId).toBe("s");
    });

    it("released near an outline: binds and snaps; the highlight follows the target", () => {
      const unbound = { ...a, endBinding: null };
      const { store } = setup([s, t, unbound]);
      store.getState().beginPointEdit("a", 1);
      store.getState().updatePointEdit({ x: 306, y: 20 }, false);
      expect(store.getState().pointEdit?.preview).toMatchObject({ endBinding: { elementId: "t" } });
      store.getState().endPointEdit();
      expect(arrowOf(store).endBinding?.elementId).toBe("t");
      near(ends(arrowOf(store))[1], 300, 20);
    });

    it("Ctrl/Cmd (bind: false) disables binding", () => {
      const unbound = { ...a, endBinding: null };
      const { store } = setup([s, t, unbound]);
      store.getState().beginPointEdit("a", 1);
      store.getState().updatePointEdit({ x: 306, y: 20 }, false, false);
      store.getState().endPointEdit();
      expect(arrowOf(store).endBinding).toBeNull();
      near(ends(arrowOf(store))[1], 306, 20);
    });

    it("never binds both ends to the same shape at the same point", () => {
      const { store } = setup([s, t, a]);
      store.getState().beginPointEdit("a", 1);
      store.getState().updatePointEdit({ x: 104, y: 51 }, false);
      store.getState().endPointEdit();
      expect(arrowOf(store).endBinding).toBeNull();
      expect(arrowOf(store).startBinding?.elementId).toBe("s");
    });

    it("both ends on the same shape at different points is allowed", () => {
      const { store } = setup([s, t, a]);
      store.getState().beginPointEdit("a", 1);
      store.getState().updatePointEdit({ x: 50, y: 104 }, false);
      store.getState().endPointEdit();
      expect(arrowOf(store).endBinding?.elementId).toBe("s");
    });
  });

  it("Alt-drag duplicate of a box and its arrow: the copy arrow is bound to the copy box", () => {
    const { store } = setup([s, t, a]);
    store.getState().setSelection(["s", "a"]);
    store.getState().beginMove(["s", "a"], { duplicate: true });
    store.getState().updateMove({ dx: 0, dy: 300 });
    store.getState().endMove();
    const copies = [...store.getState().elements.values()].filter(
      (el) => !["s", "t", "a"].includes(el.id),
    );
    const copyBox = copies.find((el) => el.type === "rectangle");
    const copyArrow = copies.find((el) => el.type === "arrow") as Arrow;
    expect(copyArrow.startBinding?.elementId).toBe(copyBox?.id);
    expect(copyArrow.endBinding ?? null).toBeNull();
    near(ends(copyArrow)[0], 100, 350);
    // The originals did not change.
    expect(arrowOf(store).version).toBe(1);
  });
});

describe("freedraw", () => {
  type Freedraw = ElementOfType<"freedraw">;
  const strokeOf = (store: ReturnType<typeof setup>["store"]) =>
    [...store.getState().elements.values()].find((el) => el.type === "freedraw") as Freedraw;

  function scribble(store: ReturnType<typeof setup>["store"]) {
    store.getState().beginDraft({ x: 0, y: 0 });
    for (const point of [
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 30, y: 0 },
      { x: 30, y: 40 },
    ]) {
      store.getState().moveDraft(point, false);
    }
  }

  it("commits one simplified, normalized stroke as one undo step and stays active", () => {
    const { store, sent } = setup();
    store.getState().selectTool("freedraw");
    store.getState().setSelectedIds(new Set(["previous"]));
    scribble(store);
    expect(store.getState().elements.size).toBe(0);
    store.getState().completeDraft();
    const stroke = strokeOf(store);
    expect(stroke).toMatchObject({ x: 0, y: 0, width: 30, height: 40, version: 1 });
    expect(stroke.points).toEqual([
      [0, 0],
      [30, 0],
      [30, 40],
    ]);
    expect(sent).toHaveLength(1);
    expect(store.getState().history.undoStack).toHaveLength(1);
    expect(store.getState()).toMatchObject({ tool: "freedraw", toolLocked: false, draft: null });
    expect([...store.getState().selectedIds]).toEqual(["previous"]);
    store.getState().undo();
    expect(strokeOf(store).isDeleted).toBe(true);
  });

  it("skips points by screen distance, using the viewport scale", () => {
    const { store } = setup();
    store.getState().setViewport({ x: 0, y: 0, scale: 10 });
    store.getState().selectTool("freedraw");
    store.getState().beginDraft({ x: 0, y: 0 });
    store.getState().moveDraft({ x: 0.2, y: 0 }, false); // 2 screen px: kept
    store.getState().moveDraft({ x: 0.3, y: 0 }, false); // 1 screen px: skipped
    expect((store.getState().draft as Freedraw).points).toHaveLength(2);
  });

  it("a click draws no dot and Escape mid-stroke commits nothing", () => {
    const { store, adapter } = setup();
    store.getState().selectTool("freedraw");
    store.getState().beginDraft({ x: 5, y: 5 });
    store.getState().completeDraft();
    scribble(store);
    store.getState().resetTool();
    expect(store.getState().draft).toBeNull();
    expect(adapter.sendElements).not.toHaveBeenCalled();
  });

  it("a Transformer resize of one stroke scales its points (data matches the drawing)", () => {
    const { store } = setup();
    store.getState().selectTool("freedraw");
    scribble(store);
    store.getState().completeDraft();
    const stroke = strokeOf(store);
    store.getState().beginTransform([stroke.id]);
    store
      .getState()
      .endTransform([
        elementFromNodeTransform(stroke, { x: 100, y: 100, scaleX: 2, scaleY: 0.5, rotation: 0 }),
      ]);
    const resized = strokeOf(store);
    expect(resized).toMatchObject({ x: 70, y: 90, width: 60, height: 20, version: 2 });
    expect(resized.points).toEqual([
      [0, 0],
      [60, 0],
      [60, 20],
    ]);
    // The drawn path (points) fills exactly the stored box.
    expect(getElementBounds(resized)).toEqual({ minX: 70, minY: 90, maxX: 130, maxY: 110 });
    expect(store.getState().history.undoStack).toHaveLength(2);
  });
});

describe("eraser", () => {
  const box = (id: string, x: number, extra: Partial<ElementOfType<"rectangle">> = {}) =>
    createElement({
      type: "rectangle",
      id,
      x,
      y: 0,
      width: 100,
      height: 100,
      fillColor: "#ffc9c9",
      ...extra,
    });
  const eraser = (initial: CanvasElement[]) => {
    const ctx = setup(initial);
    ctx.store.getState().selectTool("eraser");
    return ctx;
  };
  const previewIds = (store: ReturnType<typeof setup>["store"]) =>
    [...(store.getState().erase?.ids ?? [])].sort();

  it("previews while dragging and erases everything on release in ONE commit and undo step", () => {
    const { store, sent } = eraser([box("a", 0), box("b", 200), box("c", 400)]);
    store.getState().beginErase({ x: 50, y: 50 });
    store.getState().eraseTo({ x: 250, y: 50 });
    expect(previewIds(store)).toEqual(["a", "b"]);
    expect(sent).toHaveLength(0);
    store.getState().endErase();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((el) => el.id).sort()).toEqual(["a", "b"]);
    const { elements, history, erase, tool } = store.getState();
    expect(elements.get("a")).toMatchObject({ isDeleted: true, version: 2 });
    expect(elements.get("b")?.isDeleted).toBe(true);
    expect(elements.get("c")?.isDeleted).toBe(false);
    expect(history.undoStack).toHaveLength(1);
    expect(erase).toBeNull();
    expect(tool).toBe("eraser");
    store.getState().undo();
    expect(store.getState().elements.get("a")?.isDeleted).toBe(false);
    expect(store.getState().elements.get("b")?.isDeleted).toBe(false);
  });

  it("skips locked elements", () => {
    const { store, sent } = eraser([box("a", 0, { locked: true })]);
    store.getState().beginErase({ x: 50, y: 50 });
    store.getState().endErase();
    expect(sent).toHaveLength(0);
    expect(store.getState().history.undoStack).toHaveLength(0);
  });

  it("erasing one group member erases (and previews) the whole group, never locked members", () => {
    const { store, sent } = eraser([
      box("a", 0, { groupIds: ["g"] }),
      box("b", 200, { groupIds: ["g"] }),
      box("c", 400, { groupIds: ["g"], locked: true }),
    ]);
    store.getState().beginErase({ x: 50, y: 50 });
    expect(previewIds(store)).toEqual(["a", "b"]);
    store.getState().endErase();
    expect(sent[0]?.map((el) => el.id).sort()).toEqual(["a", "b"]);
    expect(store.getState().elements.get("c")?.isDeleted).toBe(false);
  });

  it("cancelErase and Escape (resetTool) commit nothing", () => {
    const { store, sent } = eraser([box("a", 0)]);
    store.getState().beginErase({ x: 50, y: 50 });
    store.getState().cancelErase();
    expect(store.getState().erase).toBeNull();
    store.getState().beginErase({ x: 50, y: 50 });
    store.getState().resetTool();
    expect(store.getState().erase).toBeNull();
    store.getState().endErase();
    expect(sent).toHaveLength(0);
  });

  it("does nothing unless the eraser is active; blocks undo while dragging", () => {
    const { store } = setup([box("a", 0)]);
    store.getState().beginErase({ x: 50, y: 50 });
    expect(store.getState().erase).toBeNull();
    store.getState().commit([{ ...box("a", 0), x: 5 }], { history: true });
    store.getState().selectTool("eraser");
    store.getState().beginErase({ x: 500, y: 500 });
    expect(store.getState().erase).not.toBeNull();
    expect(store.getState().undo()).toBe(false);
    store.getState().endErase(); // nothing hit: no commit, no entry
    expect(store.getState().history.undoStack).toHaveLength(1);
  });

  it("removes erased elements from the selection", () => {
    const { store } = eraser([box("a", 0), box("b", 200)]);
    store.getState().setSelection(["a", "b"]);
    store.getState().beginErase({ x: 50, y: 50 });
    store.getState().endErase();
    expect([...store.getState().selectedIds]).toEqual(["b"]);
  });

  it("erasing a shape with a bound arrow is one commit and one undo step; undo rebinds", () => {
    const a = createElement({
      type: "arrow",
      id: "a",
      x: 100,
      y: 50,
      width: 200,
      height: 0,
      points: [
        [0, 0],
        [200, 0],
      ],
      startBinding: { elementId: "s", anchor: [1, 0.5] },
      endBinding: { elementId: "t", anchor: [0, 0.5] },
    });
    const { store, sent } = eraser([box("s", 0), box("t", 300), a]);
    store.getState().beginErase({ x: 20, y: 20 });
    store.getState().endErase();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.map((el) => el.id).sort()).toEqual(["a", "s"]);
    const arrow = () => store.getState().elements.get("a") as ElementOfType<"arrow">;
    expect(arrow().startBinding).toBeNull();
    expect(arrow().endBinding?.elementId).toBe("t");
    expect(store.getState().history.undoStack).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().elements.get("s")?.isDeleted).toBe(false);
    expect(arrow().startBinding).toEqual({ elementId: "s", anchor: [1, 0.5] });
    expect(arrow().isDeleted).toBe(false);
  });
});

describe("applyRemoteElements", () => {
  const a = createElement({ type: "rectangle", id: "a", version: 3, versionNonce: 5 });
  const b = createElement({ type: "ellipse", id: "b", version: 3, versionNonce: 5 });

  it("stores winners as given (no bump), in ONE store update, without history or sending", () => {
    const { store, adapter } = setup([a, b]);
    let updates = 0;
    store.subscribe(() => updates++);
    const newer = { ...a, x: 99, version: 4 };
    const fresh = createElement({ type: "diamond", id: "c" });
    store.getState().applyRemoteElements([newer, fresh]);
    expect(updates).toBe(1);
    expect(store.getState().elements.get("a")).toBe(newer);
    expect(store.getState().elements.get("c")).toBe(fresh);
    expect(store.getState().history.undoStack).toHaveLength(0);
    expect(adapter.sendElements).not.toHaveBeenCalled();
  });

  it("drops stale copies (shouldAccept) and elements being edited locally (activeIds)", () => {
    const { store } = setup([a, b]);
    store.getState().setActiveIds(new Set(["b"]));
    let updates = 0;
    store.subscribe(() => updates++);
    store.getState().applyRemoteElements([
      { ...a, x: 1, version: 2 },
      { ...b, x: 1, version: 9 },
    ]);
    expect(updates).toBe(0);
    expect(store.getState().elements.get("a")).toBe(a);
    expect(store.getState().elements.get("b")).toBe(b);
  });
});

describe("applyRemoteElements never acts like a local edit", () => {
  it("never calls commit, and does not recompute or send bound arrows", () => {
    const shape = createElement({
      type: "rectangle",
      id: "s",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const arrow = createElement({
      type: "arrow",
      id: "arr",
      x: 100,
      y: 50,
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
      startBinding: { elementId: "s", anchor: [1, 0.5] },
    });
    const { store, adapter } = setup([shape, arrow]);
    const commit = vi.fn(store.getState().commit);
    store.setState({ commit });
    store.getState().applyRemoteElements([{ ...shape, x: 500, version: shape.version + 1 }]);
    expect(commit).not.toHaveBeenCalled();
    expect(adapter.sendElements).not.toHaveBeenCalled();
    expect(store.getState().elements.get("arr")).toBe(arrow);
    expect(store.getState().history.undoStack).toHaveLength(0);
  });
});

describe("localCommits", () => {
  it("counts local commits only: never remote updates, replaceElements or hydrate", () => {
    const a = createElement({ type: "rectangle", id: "a" });
    const { store } = setup([a]);
    expect(store.getState().localCommits).toBe(0);
    store.getState().commit([{ ...a, x: 5 }], { history: true });
    store.getState().commit([createElement({ type: "ellipse", id: "b" })]);
    expect(store.getState().localCommits).toBe(2);
    store.getState().undo();
    expect(store.getState().localCommits).toBe(3);
    store.getState().applyRemoteElements([{ ...a, version: 99 }]);
    store.getState().replaceElements([a]);
    store.getState().hydrate([a]);
    store.getState().commit([]);
    expect(store.getState().localCommits).toBe(3);
  });
});

describe("waitForLoad", () => {
  it("ignores every commit until the first hydrate, so an empty scene is never sent", () => {
    const { adapter } = fakeAdapter();
    const store = createEditorStore(adapter, { measureText: fakeMeasure, waitForLoad: true });
    expect(store.getState().loaded).toBe(false);
    store.getState().commit([createElement({ type: "rectangle", id: "early" })], { history: true });
    expect(store.getState().elements.size).toBe(0);
    expect(store.getState().history.undoStack).toHaveLength(0);
    expect(adapter.sendElements).not.toHaveBeenCalled();

    store.getState().hydrate([createElement({ type: "rectangle", id: "server" })]);
    expect(store.getState().loaded).toBe(true);
    store.getState().commit([createElement({ type: "rectangle", id: "late" })]);
    expect([...store.getState().elements.keys()]).toEqual(["server", "late"]);
    expect(adapter.sendElements).toHaveBeenCalledTimes(1);
  });

  it("is off by default (unit tests and tools commit without hydrating)", () => {
    const { adapter } = fakeAdapter();
    const store = createEditorStore(adapter, { measureText: fakeMeasure });
    store.getState().commit([createElement({ type: "rectangle", id: "a" })]);
    expect(adapter.sendElements).toHaveBeenCalledTimes(1);
  });
});

describe("setRole and replaceElements", () => {
  it("stores the role from the server (null for guests)", () => {
    const { store } = setup();
    expect(store.getState().role).toBeNull();
    store.getState().setRole("VIEWER");
    expect(store.getState().role).toBe("VIEWER");
  });

  it("replaceElements takes the server copy as is: no bump, no send, no history", () => {
    const a = createElement({ type: "rectangle", id: "a", version: 7 });
    const b = createElement({ type: "rectangle", id: "b" });
    const { store, adapter } = setup([a, b]);
    store.getState().setSelectedIds(new Set(["a", "b"]));
    const server = createElement({ type: "rectangle", id: "a", version: 3 });
    store.getState().replaceElements([server]);
    expect([...store.getState().elements.values()]).toEqual([server]);
    expect([...store.getState().selectedIds]).toEqual(["a"]);
    expect(adapter.sendElements).not.toHaveBeenCalled();
    expect(store.getState().history.undoStack).toHaveLength(0);
  });
});

describe("importScene (JSON import)", () => {
  const box = (id: string, x: number, z: number, extra = {}) =>
    createElement({ type: "rectangle", id, x, y: 0, width: 100, height: 100, zIndex: z, ...extra });
  const scene = () => [
    box("s", 0, 1, { groupIds: ["g"], text: "start" }),
    box("t", 300, 2, { groupIds: ["g"] }),
    createElement({
      type: "arrow",
      id: "a",
      x: 100,
      y: 50,
      width: 200,
      height: 0,
      points: [
        [0, 0],
        [200, 0],
      ],
      startBinding: { elementId: "s", anchor: [1, 0.5] },
      endBinding: { elementId: "t", anchor: [0, 0.5] },
      zIndex: 3,
    }),
  ];
  const live = (store: ReturnType<typeof setup>["store"]) =>
    [...store.getState().elements.values()].filter((el) => !el.isDeleted);

  /** Content without ids, versions and zIndex numbers; groups and bindings by position. */
  const content = (elements: CanvasElement[]) => {
    const sorted = [...elements].sort((p, q) => p.zIndex - q.zIndex);
    const index = new Map(sorted.map((el, i) => [el.id, i]));
    const groups = new Map<string, number>();
    return sorted.map((el) => {
      const rest: Record<string, unknown> = { ...el };
      for (const key of ["id", "version", "versionNonce", "updatedAt", "zIndex"]) delete rest[key];
      rest.groupIds = el.groupIds.map((g) => {
        if (!groups.has(g)) groups.set(g, groups.size);
        return groups.get(g);
      });
      for (const key of ["startBinding", "endBinding"] as const) {
        const binding = key in el ? (el as Record<string, unknown>)[key] : undefined;
        if (binding && typeof binding === "object" && "elementId" in binding) {
          rest[key] = { ...binding, elementId: index.get(binding.elementId as string) };
        }
      }
      return rest;
    });
  };

  it("serialize -> parse -> Replace gives the same content with new ids", () => {
    const original = scene();
    const { store } = setup([box("old", 900, 1)]);
    const parsed = parseScene(JSON.stringify(serializeScene(original)));
    expect(store.getState().importScene(parsed.elements, "replace", { x: 0, y: 0 })).toBe(
      "imported",
    );
    const imported = live(store);
    expect(content(imported)).toEqual(content(original));
    expect(imported.map((el) => el.id)).not.toContain("s");
    // Groups kept together, arrows bound to the right new elements.
    const byText = imported.find((el) => "text" in el && el.text === "start");
    const arrow = imported.find((el) => el.type === "arrow");
    const other = imported.find((el) => el !== byText && el !== arrow);
    expect(arrow && "startBinding" in arrow && arrow.startBinding?.elementId).toBe(byText?.id);
    expect(arrow && "endBinding" in arrow && arrow.endBinding?.elementId).toBe(other?.id);
    expect(byText?.groupIds).toEqual(other?.groupIds);
    expect(byText?.groupIds[0]).not.toBe("g");
  });

  it("Replace tombstones the old scene in ONE commit with ONE undo step", () => {
    const { store, sent } = setup([box("old", 900, 1)]);
    store.getState().setSelection(["old"]);
    store.getState().importScene(scene(), "replace", { x: 0, y: 0 });
    expect(sent).toHaveLength(1);
    expect(store.getState().history.undoStack).toHaveLength(1);
    expect(store.getState().elements.get("old")?.isDeleted).toBe(true);
    expect(store.getState().selectedIds.size).toBe(0);
    expect(store.getState().undo()).toBe(true);
    expect(live(store).map((el) => el.id)).toEqual(["old"]);
  });

  it("Add keeps the scene, moves by the offset, selects the copies, one undo step", () => {
    const { store, sent } = setup([box("old", 900, 1)]);
    store.getState().importScene([box("n", 0, 1)], "add", { x: 50, y: 60 });
    expect(sent).toHaveLength(1);
    expect(store.getState().history.undoStack).toHaveLength(1);
    const [copyId] = [...store.getState().selectedIds];
    expect(store.getState().elements.get(copyId ?? "")).toMatchObject({ x: 50, y: 60, zIndex: 2 });
    expect(live(store)).toHaveLength(2);
    store.getState().undo();
    expect(live(store).map((el) => el.id)).toEqual(["old"]);
  });

  it("Add refuses to exceed the element limit; nothing changes", () => {
    const existing = Array.from({ length: MAX_SCENE_ELEMENTS - 1 }, (_, i) => box(`e${i}`, 0, i));
    const { store, sent } = setup(existing);
    const two = [box("n1", 0, 1), box("n2", 0, 2)];
    expect(store.getState().importScene(two, "add", { x: 0, y: 0 })).toBe("tooMany");
    expect(sent).toHaveLength(0);
    expect(store.getState().importScene(two, "replace", { x: 0, y: 0 })).toBe("imported");
  });

  it("does nothing while busy or when there is nothing to import", () => {
    const { store, sent } = setup([box("old", 900, 1)]);
    expect(store.getState().importScene([], "add", { x: 0, y: 0 })).toBe("empty");
    store.getState().beginTransform(["old"]);
    expect(store.getState().isBusy()).toBe(true);
    expect(store.getState().importScene(scene(), "replace", { x: 0, y: 0 })).toBe("busy");
    expect(sent).toHaveLength(0);
  });
});
