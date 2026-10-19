import { createElement, type CanvasElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import { elementSelectors, sceneOrder } from "../canvas/scene-selectors";
import type { SyncAdapter } from "../sync/sync-adapter";
import { fakeMeasure } from "../test/fake-measure";
import { createEditorStore, type EditorStore } from "./editor-store";

function setup(initial: CanvasElement[]) {
  const adapter: SyncAdapter = {
    load: async () => [],
    sendElements: vi.fn(),
    status: "saved",
    subscribeStatus: () => () => undefined,
    dispose: () => undefined,
  };
  const store = createEditorStore(adapter, { measureText: fakeMeasure });
  store.getState().hydrate(initial);
  return store;
}

/** Everything the scene layer reads: use-visible-ids' triggers and every per-element selector. */
function sceneInputs(state: EditorStore, ids: string[]) {
  return [
    state.elements,
    state.selectedIds,
    state.move,
    state.transform,
    state.pointEdit,
    state.textEdit,
    state.viewport,
    ...ids.flatMap((id) => Object.values(elementSelectors).map((select) => select(id)(state))),
  ];
}

describe("collaborators in the store", () => {
  it("starts empty and is replaced as a whole by setCollaborators", () => {
    const store = setup([]);
    expect(store.getState().collaborators.size).toBe(0);
    const next = new Map([["u1", { name: "Asha", color: "#b91c1c" }]]);
    store.getState().setCollaborators(next);
    expect(store.getState().collaborators).toBe(next);
  });

  it("does not change anything the scene layer subscribes to (no scene re-render)", () => {
    const elements = [
      createElement({ type: "rectangle", id: "a" }),
      createElement({ type: "ellipse", id: "b" }),
    ];
    const store = setup(elements);
    store.getState().setSelectedIds(new Set(["a"]));
    const ids = sceneOrder(store.getState().elements).map((element) => element.id);
    const before = sceneInputs(store.getState(), ids);

    store.getState().setCollaborators(new Map([["u1", { name: "Asha", color: "#b91c1c" }]]));
    store.getState().setCollaborators(new Map());

    const after = sceneInputs(store.getState(), ids);
    expect(after).toHaveLength(before.length);
    after.forEach((value, i) => expect(Object.is(value, before[i]), `input ${i}`).toBe(true));
  });
});
