import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { createEditorStore } from "../store/editor-store";
import type { EditorStore } from "../store/editor-store";
import type { SyncAdapter } from "@/shared/sync/sync-adapter";
import { fakeMeasure } from "@/shared/test/fake-measure";
import {
  alwaysRenderedIds,
  elementSelectors,
  sceneOrder,
  selectHasContent,
} from "./scene-selectors";

const adapter: SyncAdapter = {
  status: "saved",
  load: async () => [],
  sendElements: () => {},
  subscribeStatus: () => () => {},
  dispose: () => {},
};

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
const other = createElement({
  type: "ellipse",
  id: "o",
  x: 0,
  y: 500,
  width: 50,
  height: 50,
  zIndex: 3,
});
const arrow = createElement({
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
  zIndex: 4,
});

function setup(initial: CanvasElement[] = [s, t, other, arrow]) {
  const store = createEditorStore(adapter, { measureText: fakeMeasure });
  store.getState().hydrate(initial);
  return store;
}

/** Every per-element selector's current value for `id`. */
const snapshot = (state: EditorStore, id: string) =>
  Object.values(elementSelectors).map((make) => make(id)(state));

describe("per-element selectors", () => {
  it("committing one element leaves every other element's selector values identical", () => {
    const store = setup();
    const before = snapshot(store.getState(), "o");
    store.getState().commit([{ ...store.getState().elements.get("t")!, fillColor: "#ffc9c9" }], {
      history: true,
    });
    const after = snapshot(store.getState(), "o");
    after.forEach((value, i) => expect(value).toBe(before[i]));
    expect(elementSelectors.element("t")(store.getState())).not.toBe(t);
  });

  it("during a move only moving elements get an offset and only bound arrows a preview", () => {
    const store = setup();
    const before = snapshot(store.getState(), "o");
    store.getState().beginMove(["s"]);
    store.getState().updateMove({ dx: 0, dy: 30 }); // first update commits at once
    store.getState().updateMove({ dx: 0, dy: 40 }); // throttled: 10 not committed yet
    const state = store.getState();
    expect(elementSelectors.offsetY("s")(state)).toBe(10);
    expect(elementSelectors.offsetY("t")(state)).toBe(0);
    expect(elementSelectors.preview("a")(state)).toBeDefined();
    expect(elementSelectors.preview("t")(state)).toBeUndefined();
    // The unrelated element: same values, even across many store updates.
    snapshot(state, "o").forEach((value, i) => expect(value).toBe(before[i]));
    // Repeated reads within one state return the same preview object.
    expect(elementSelectors.preview("a")(state)).toBe(elementSelectors.preview("a")(state));
    store.getState().endMove();
  });

  it("hidden, hideText and faded follow the editor state", () => {
    const text = createElement({
      type: "text",
      id: "x",
      x: 1000,
      text: "hi",
      width: 20,
      height: 25,
    });
    const store = setup([s, text]);
    store.getState().editText("x");
    expect(elementSelectors.hidden("x")(store.getState())).toBe(true);
    store.getState().endTextEdit();
    store.getState().editText("s");
    expect(elementSelectors.hidden("s")(store.getState())).toBe(false);
    expect(elementSelectors.hideText("s")(store.getState())).toBe(true);
    store.getState().endTextEdit();
    store.getState().selectTool("eraser");
    store.getState().beginErase({ x: 2, y: 2 });
    expect(elementSelectors.faded("s")(store.getState())).toBe(true);
    expect(elementSelectors.faded("x")(store.getState())).toBe(false);
  });
});

describe("sceneOrder", () => {
  it("is cached per elements map and follows zIndex", () => {
    const store = setup();
    const { elements } = store.getState();
    expect(sceneOrder(elements)).toBe(sceneOrder(elements));
    expect(sceneOrder(elements).map((el) => el.id)).toEqual(["s", "t", "o", "a"]);
  });
});

describe("selectHasContent", () => {
  it("is true only with a live element", () => {
    const live = createElement({ type: "rectangle", id: "a" });
    const gone = { ...createElement({ type: "rectangle", id: "b" }), isDeleted: true };
    expect(selectHasContent({ elements: new Map() })).toBe(false);
    expect(selectHasContent({ elements: new Map([["b", gone]]) })).toBe(false);
    expect(
      selectHasContent({
        elements: new Map([
          ["a", live],
          ["b", gone],
        ]),
      }),
    ).toBe(true);
  });
});

describe("alwaysRenderedIds", () => {
  it("includes the selection, moving elements and their bound arrows, and edits", () => {
    const store = setup();
    store.getState().setSelection(["o"]);
    store.getState().beginMove(["s"]);
    expect([...alwaysRenderedIds(store.getState())].sort()).toEqual(["a", "o", "s"]);
    store.getState().endMove();
  });
});
