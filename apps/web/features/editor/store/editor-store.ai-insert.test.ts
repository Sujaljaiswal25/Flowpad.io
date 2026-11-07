import {
  MAX_SCENE_ELEMENTS,
  createElement,
  getSelectionBounds,
  recomputeBoundArrows,
} from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import { MAX_GENERATED_ELEMENTS, insertViewport } from "../lib/insert-diagram";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { generatedDiagram } from "@/shared/test/generated-diagram";
import { createEditorStore } from "./editor-store";
import type { EditorStoreApi } from "./editor-store";

// AI diagram insert (task 5.6, LLD 5.5 step 7, CLAUDE.md rule 28).

const SIZE = { width: 1200, height: 800 };

function setup(initial: CanvasElement[] = [], options: { load?: boolean } = {}) {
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
  const store = createEditorStore(adapter, { measureText: fakeMeasure, waitForLoad: true });
  if (options.load !== false) store.getState().hydrate(initial);
  store.getState().setRole("EDITOR");
  store.getState().setViewSize(SIZE);
  return { store, sent };
}

const live = (store: EditorStoreApi) =>
  [...store.getState().elements.values()].filter((el) => !el.isDeleted);
const rect = (id: string, x = 0) =>
  createElement({ type: "rectangle", id, x, y: 0, width: 100, height: 60, zIndex: 1 });

describe("insertGenerated", () => {
  it("inserts everything in ONE commit with ONE undo step, at version 1, and selects it", () => {
    const diagram = generatedDiagram();
    const { store, sent } = setup([rect("old")]);
    const result = store.getState().insertGenerated(diagram);
    expect(result).toEqual({ status: "inserted", count: diagram.length, dropped: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toHaveLength(diagram.length);
    for (const el of sent[0]!) expect(el.version).toBe(1);
    expect(store.getState().history.undoStack).toHaveLength(1);
    expect(store.getState().history.undoStack[0]?.before).toEqual([]);
    expect([...store.getState().selectedIds].sort()).toEqual(sent[0]!.map((el) => el.id).sort());
    expect(live(store)).toHaveLength(diagram.length + 1);
  });

  it("one undo removes the whole diagram, redo brings it back", () => {
    const { store, sent } = setup([rect("old")]);
    store.getState().insertGenerated(generatedDiagram());
    const ids = sent[0]!.map((el) => el.id).sort();
    expect(store.getState().undo()).toBe(true);
    expect(live(store).map((el) => el.id)).toEqual(["old"]);
    expect(sent[1]?.every((el) => el.isDeleted)).toBe(true);
    expect(store.getState().history.undoStack).toHaveLength(0);
    expect(store.getState().redo()).toBe(true);
    expect(
      live(store)
        .map((el) => el.id)
        .filter((id) => id !== "old")
        .sort(),
    ).toEqual(ids);
    expect([...store.getState().selectedIds].sort()).toEqual(ids);
  });

  it.each([
    ["the origin at zoom 1", { x: 0, y: 0, scale: 1 }],
    ["a non-zero offset at zoom 2", { x: -2500, y: 1300, scale: 2 }],
    ["a non-zero offset at zoom 0.3", { x: 400, y: -900, scale: 0.3 }],
  ])("keeps the bound arrows as generated at %s", (_, viewport) => {
    const { store, sent } = setup();
    store.getState().setViewport(viewport);
    store.getState().insertGenerated(generatedDiagram());
    const inserted = sent[0]!;
    const ids = new Set(inserted.map((el) => el.id));
    const arrows = inserted.filter((el) => el.type === "arrow");
    expect(arrows.length).toBeGreaterThan(40);
    for (const arrow of arrows) {
      // Not bumped by commit's recompute: still the copy pasteElements made.
      expect(arrow.version).toBe(1);
      expect(ids.has(arrow.startBinding!.elementId)).toBe(true);
      expect(ids.has(arrow.endBinding!.elementId)).toBe(true);
    }
    expect(recomputeBoundArrows(store.getState().elements, ids)).toEqual([]);
  });

  it("puts any tool, locked or not, back to select", () => {
    const { store } = setup();
    store.getState().lockTool("rectangle");
    store.getState().insertGenerated(generatedDiagram(3));
    expect(store.getState().tool).toBe("selection");
    expect(store.getState().toolLocked).toBe(false);
  });

  it("pans or fits the view to the diagram outside history and without sending", () => {
    const { store, sent } = setup();
    const start = { x: 37, y: -12, scale: 3 };
    store.getState().setViewport(start);
    store.getState().insertGenerated(generatedDiagram());
    const viewport = store.getState().viewport;
    expect(viewport).toEqual(insertViewport(getSelectionBounds(sent[0]!)!, start, SIZE));
    // 40 nodes do not fit 1200 x 800 at zoom 3: fitted, at most 100%.
    expect(viewport.scale).toBeLessThanOrEqual(1);
    expect(viewport.scale).toBeGreaterThanOrEqual(0.1);
    expect(viewport).not.toEqual(start);
    // The view is not part of the undo step and was never sent.
    expect(sent).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().viewport).toEqual(viewport);
  });

  it("keeps the zoom when the diagram fits", () => {
    const { store } = setup();
    const start = { x: 100, y: 100, scale: 0.5 };
    store.getState().setViewport(start);
    store.getState().insertGenerated(generatedDiagram(3));
    const viewport = store.getState().viewport;
    expect(viewport.scale).toBe(0.5);
    // Already centered by the placement, so the pan is (almost) unchanged.
    expect(viewport.x).toBeCloseTo(start.x, 6);
    expect(viewport.y).toBeCloseTo(start.y, 6);
  });

  it("drops invalid elements and counts them", () => {
    const { store, sent } = setup();
    const diagram = generatedDiagram(3);
    const bad = [
      { ...rect("bad1"), width: Number.NaN },
      { ...rect("bad2"), type: "nope" },
    ];
    const result = store.getState().insertGenerated([...diagram, ...(bad as CanvasElement[])]);
    expect(result).toEqual({ status: "inserted", count: diagram.length, dropped: 2 });
    expect(sent[0]).toHaveLength(diagram.length);
  });

  it(`inserts at most ${MAX_GENERATED_ELEMENTS} elements`, () => {
    const { store, sent } = setup();
    const many = Array.from({ length: MAX_GENERATED_ELEMENTS + 5 }, (_, i) => rect(`r${i}`, i));
    const result = store.getState().insertGenerated(many);
    expect(result).toEqual({ status: "inserted", count: MAX_GENERATED_ELEMENTS, dropped: 5 });
    expect(sent[0]).toHaveLength(MAX_GENERATED_ELEMENTS);
  });

  it("returns empty when nothing valid is left", () => {
    const { store, sent } = setup();
    const result = store
      .getState()
      .insertGenerated([{ ...rect("x"), type: "nope" } as unknown as CanvasElement]);
    expect(result).toEqual({ status: "empty", count: 0, dropped: 1 });
    expect(sent).toHaveLength(0);
  });

  it("refuses near the 5,000 live element limit: tooMany, nothing changes, nothing sent", () => {
    const existing = Array.from({ length: MAX_SCENE_ELEMENTS - 50 }, (_, i) => rect(`e${i}`, i));
    const { store, sent } = setup(existing);
    const before = store.getState();
    const result = store.getState().insertGenerated(generatedDiagram());
    expect(result.status).toBe("tooMany");
    const after = store.getState();
    expect(after.elements).toBe(before.elements);
    expect(after.history).toBe(before.history);
    expect(after.viewport).toBe(before.viewport);
    expect(after.selectedIds).toBe(before.selectedIds);
    expect(sent).toHaveLength(0);
  });
});

describe("insertGenerated refusals change nothing", () => {
  const expectUnchanged = (store: EditorStoreApi, sent: CanvasElement[][], run: () => void) => {
    const before = store.getState();
    run();
    const after = store.getState();
    expect(after.elements).toBe(before.elements);
    expect(after.history).toBe(before.history);
    expect(after.viewport).toBe(before.viewport);
    expect(after.selectedIds).toBe(before.selectedIds);
    expect(after.tool).toBe(before.tool);
    expect(sent).toHaveLength(0);
  };

  it("a viewer", () => {
    const { store, sent } = setup([rect("old")]);
    store.getState().setRole("VIEWER");
    expectUnchanged(store, sent, () =>
      expect(store.getState().insertGenerated(generatedDiagram(3)).status).toBe("readOnly"),
    );
  });

  it("during a gesture (busy)", () => {
    const { store, sent } = setup([rect("old")]);
    store.getState().beginTransform(["old"]);
    expect(store.getState().isBusy()).toBe(true);
    expectUnchanged(store, sent, () =>
      expect(store.getState().insertGenerated(generatedDiagram(3)).status).toBe("busy"),
    );
  });

  it("before the first load", () => {
    const { store, sent } = setup([], { load: false });
    expectUnchanged(store, sent, () =>
      expect(store.getState().insertGenerated(generatedDiagram(3)).status).toBe("notLoaded"),
    );
  });

  it.each([
    ["not measured", null],
    ["zero width", { width: 0, height: 800 }],
    ["zero height", { width: 1200, height: 0 }],
  ])("with the canvas size %s", (_, size) => {
    const { store, sent } = setup([rect("old")]);
    store.getState().setViewSize(size);
    expectUnchanged(store, sent, () =>
      expect(store.getState().insertGenerated(generatedDiagram(3)).status).toBe("notLoaded"),
    );
  });
});
