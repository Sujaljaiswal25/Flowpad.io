import { createElement, type CanvasElement } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import { elementSelectors, sceneOrder } from "../lib/scene-selectors";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import { createEditorStore, type EditorStore } from "./editor-store";

function setupWithAdapter(initial: CanvasElement[]) {
  const adapter = {
    load: async () => [],
    sendElements: vi.fn(),
    sendCursor: vi.fn(),
    status: "saved",
    subscribeStatus: () => () => undefined,
    dispose: () => undefined,
  } satisfies SyncAdapter;
  const store = createEditorStore(adapter, { measureText: fakeMeasure });
  store.getState().hydrate(initial);
  return { store, adapter };
}

const setup = (initial: CanvasElement[]) => setupWithAdapter(initial).store;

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

describe("remote cursors in the store", () => {
  const seen = (x: number) => ({ x, y: x, lastSeen: 1, stale: false });
  const scene = () => [
    createElement({ type: "rectangle", id: "a" }),
    createElement({ type: "ellipse", id: "b" }),
  ];

  it("applies a patch: points replace, null removes; an empty patch keeps the map", () => {
    const store = setup([]);
    store.getState().updateRemoteCursors(
      new Map([
        ["u1", seen(1)],
        ["u2", seen(2)],
      ]),
    );
    store.getState().updateRemoteCursors(
      new Map([
        ["u1", seen(5)],
        ["u2", null],
      ]),
    );
    expect(Object.fromEntries(store.getState().remoteCursors)).toEqual({ u1: seen(5) });
    const before = store.getState().remoteCursors;
    store.getState().updateRemoteCursors(new Map([["nobody", null]]));
    expect(store.getState().remoteCursors).toBe(before);
    store.getState().clearRemoteCursors();
    expect(store.getState().remoteCursors.size).toBe(0);
  });

  it("cursor traffic does not change anything the scene layer subscribes to", () => {
    const store = setup(scene());
    const ids = sceneOrder(store.getState().elements).map((element) => element.id);
    const before = sceneInputs(store.getState(), ids);
    for (let i = 0; i < 50; i++) {
      store.getState().updateRemoteCursors(new Map([[`u${i % 20}`, seen(i)]]));
    }
    store.getState().clearRemoteCursors();
    const after = sceneInputs(store.getState(), ids);
    after.forEach((value, i) => expect(Object.is(value, before[i]), `input ${i}`).toBe(true));
  });

  it("sendCursor only forwards to the adapter: no commit, history, queue or localCommits", () => {
    const { store, adapter } = setupWithAdapter(scene());
    const { elements, history, localCommits } = store.getState();
    store.getState().sendCursor({ x: 1, y: 2 });
    store.getState().sendCursor(null);
    expect(adapter.sendCursor.mock.calls).toEqual([
      [{ x: 1, y: 2 }, false],
      [null, false],
    ]);
    expect(adapter.sendElements).not.toHaveBeenCalled();
    expect(store.getState().elements).toBe(elements);
    expect(store.getState().history).toBe(history);
    expect(store.getState().localCommits).toBe(localCommits);
  });

  it("sendCursor carries the laser flag while the laser is down, never with a leave", () => {
    const { store, adapter } = setupWithAdapter(scene());
    expect(store.getState().laserActive).toBe(false);
    store.getState().setLaserActive(true);
    store.getState().sendCursor({ x: 1, y: 2 });
    store.getState().sendCursor(null);
    store.getState().setLaserActive(false);
    store.getState().sendCursor({ x: 3, y: 4 });
    expect(adapter.sendCursor.mock.calls).toEqual([
      [{ x: 1, y: 2 }, true],
      [null, false],
      [{ x: 3, y: 4 }, false],
    ]);
  });

  it("setLaserActive touches nothing else: no commit, history or scene inputs", () => {
    const { store, adapter } = setupWithAdapter(scene());
    const before = sceneInputs(store.getState(), ["a", "b"]);
    const { history } = store.getState();
    store.getState().setLaserActive(true);
    store.getState().setLaserActive(true);
    expect(adapter.sendElements).not.toHaveBeenCalled();
    expect(store.getState().history).toBe(history);
    const after = sceneInputs(store.getState(), ["a", "b"]);
    after.forEach((value, i) => expect(Object.is(value, before[i]), `input ${i}`).toBe(true));
  });

  it("sendCursor is safe with an adapter that has no cursors", () => {
    const store = createEditorStore(
      {
        load: async () => [],
        sendElements: () => undefined,
        status: "saved",
        subscribeStatus: () => () => undefined,
        dispose: () => undefined,
      },
      { measureText: fakeMeasure },
    );
    expect(() => store.getState().sendCursor({ x: 1, y: 1 })).not.toThrow();
  });
});
