import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { contextMenuBlocked, contextMenuKind } from "./context-target";

const rect = (id: string, x: number, extra: Partial<CanvasElement> = {}) =>
  createElement({
    type: "rectangle",
    id,
    x,
    y: 0,
    width: 100,
    height: 60,
    zIndex: 1,
    fillColor: "#ffffff",
    ...extra,
  });
const scene = (...elements: CanvasElement[]) => new Map(elements.map((el) => [el.id, el]));

const kind = (
  elements: Map<string, CanvasElement>,
  selected: string[],
  point: { x: number; y: number },
  scale = 1,
) => contextMenuKind({ elements, selectedIds: new Set(selected), scale, point });

describe("contextMenuKind", () => {
  const elements = scene(rect("a", 0), rect("b", 300));

  it("is the selection menu when the click lands on a selected element", () => {
    expect(kind(elements, ["a"], { x: 50, y: 30 })).toBe("selection");
  });

  it("is the canvas menu on an element that is NOT selected (the selection stays as it is)", () => {
    expect(kind(elements, ["a"], { x: 350, y: 30 })).toBe("canvas");
  });

  it("is the canvas menu on empty space, also while something is selected", () => {
    expect(kind(elements, ["a"], { x: 200, y: 30 })).toBe("canvas");
  });

  it("is the canvas menu with an empty selection", () => {
    expect(kind(elements, [], { x: 50, y: 30 })).toBe("canvas");
  });

  it("follows a multi-selection: any selected element under the pointer counts", () => {
    expect(kind(elements, ["a", "b"], { x: 350, y: 30 })).toBe("selection");
  });

  it("uses the same tolerance as the select tool (6 screen px)", () => {
    // 4 px outside a filled rectangle at 1x: still a hit; 20 px: not.
    expect(kind(elements, ["a"], { x: 104, y: 30 })).toBe("selection");
    expect(kind(elements, ["a"], { x: 120, y: 30 })).toBe("canvas");
  });

  it("never counts a deleted or locked element", () => {
    const gone = scene(rect("a", 0, { isDeleted: true }), rect("l", 300, { locked: true }));
    expect(kind(gone, ["a"], { x: 50, y: 30 })).toBe("canvas");
    expect(kind(gone, ["l"], { x: 350, y: 30 })).toBe("canvas");
  });

  it("the topmost element decides when two overlap", () => {
    const overlap = scene(rect("under", 0, { zIndex: 1 }), rect("over", 0, { zIndex: 2 }));
    expect(kind(overlap, ["under"], { x: 50, y: 30 })).toBe("canvas");
    expect(kind(overlap, ["over"], { x: 50, y: 30 })).toBe("selection");
  });
});

describe("contextMenuBlocked", () => {
  it("does nothing while a gesture or edit is running", () => {
    expect(contextMenuBlocked({ busy: true, buttons: 0 })).toBe(true);
  });

  it("does nothing while the primary button is held (a drag is in progress)", () => {
    expect(contextMenuBlocked({ busy: false, buttons: 1 })).toBe(true);
    expect(contextMenuBlocked({ busy: false, buttons: 3 })).toBe(true);
  });

  it("is free when idle (the right button alone does not block)", () => {
    expect(contextMenuBlocked({ busy: false, buttons: 0 })).toBe(false);
    expect(contextMenuBlocked({ busy: false, buttons: 2 })).toBe(false);
  });
});
