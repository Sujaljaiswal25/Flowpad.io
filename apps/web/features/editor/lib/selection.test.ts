import { createElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import {
  HIT_TOLERANCE_PX,
  boundsFromPoints,
  idsInBox,
  selectionAfterPointerDown,
  selectionAfterRelease,
  topmostHit,
} from "./selection";

const filledRect = (id: string, x: number, zIndex: number, extra = {}) =>
  createElement({
    type: "rectangle",
    id,
    x,
    y: 0,
    width: 100,
    height: 100,
    fillColor: "#a5d8ff",
    zIndex,
    ...extra,
  });

describe("topmostHit", () => {
  const bottom = filledRect("bottom", 0, 1);
  const top = filledRect("top", 50, 2);
  const ordered = [bottom, top];

  it("returns the top-most element under the point", () => {
    expect(topmostHit(ordered, { x: 75, y: 50 }, 1)).toBe("top");
    expect(topmostHit(ordered, { x: 25, y: 50 }, 1)).toBe("bottom");
  });

  it("returns null on empty space", () => {
    expect(topmostHit(ordered, { x: 400, y: 400 }, 1)).toBeNull();
  });

  it("skips locked and deleted elements", () => {
    const lockedTop = { ...top, locked: true };
    expect(topmostHit([bottom, lockedTop], { x: 75, y: 50 }, 1)).toBe("bottom");
    const deletedTop = { ...top, isDeleted: true };
    expect(topmostHit([bottom, deletedTop], { x: 75, y: 50 }, 1)).toBe("bottom");
  });

  it("uses a tolerance in screen pixels, divided by the zoom", () => {
    expect(HIT_TOLERANCE_PX).toBe(6);
    const line = createElement({
      type: "line",
      id: "line",
      x: 0,
      y: 0,
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
    });
    // 10 scene units away: a hit at 100% only within 6 + 1 units, so a miss...
    expect(topmostHit([line], { x: 50, y: 10 }, 1)).toBeNull();
    // ...but at 50% zoom the tolerance is 12 scene units.
    expect(topmostHit([line], { x: 50, y: 10 }, 0.5)).toBe("line");
  });

  it("follows the curve of a pill, not its box corner", () => {
    const pill = createElement({
      type: "rectangle",
      id: "pill",
      width: 200,
      height: 100,
      roundness: 10_000_000,
    });
    // On the left curve at 45 degrees: (50 - 50/sqrt 2, same).
    expect(topmostHit([pill], { x: 14.65, y: 14.65 }, 1)).toBe("pill");
    expect(topmostHit([pill], { x: 3, y: 3 }, 1)).toBeNull();
  });
});

describe("idsInBox", () => {
  const a = filledRect("a", 0, 1);
  const b = filledRect("b", 300, 2);
  const locked = filledRect("locked", 0, 3, { locked: true });
  const deleted = filledRect("deleted", 0, 4, { isDeleted: true });

  it("returns every selectable element whose bounds intersect the box", () => {
    const box = boundsFromPoints({ x: 90, y: 90 }, { x: 310, y: 10 });
    expect(idsInBox([a, b, locked, deleted], box)).toEqual(["a", "b"]);
  });

  it("uses rotated bounds", () => {
    // A 100 x 10 bar rotated 90 degrees around (50, 5) spans y -45..55.
    const bar = createElement({
      type: "rectangle",
      id: "bar",
      x: 0,
      y: 0,
      width: 100,
      height: 10,
      angle: Math.PI / 2,
    });
    expect(idsInBox([bar], boundsFromPoints({ x: 40, y: -40 }, { x: 60, y: -30 }))).toEqual([
      "bar",
    ]);
    expect(idsInBox([bar], boundsFromPoints({ x: 0, y: 0 }, { x: 30, y: 10 }))).toEqual([]);
  });
});

describe("boundsFromPoints", () => {
  it("normalizes two corners in any order", () => {
    expect(boundsFromPoints({ x: 10, y: 50 }, { x: -5, y: 20 })).toEqual({
      minX: -5,
      minY: 20,
      maxX: 10,
      maxY: 50,
    });
  });
});

describe("selectionAfterPointerDown", () => {
  const sel = (...ids: string[]) => new Set(ids);

  it("without Shift: an unselected element becomes the only selection", () => {
    const r = selectionAfterPointerDown(sel("a", "b"), "c", false);
    expect([...r.selected]).toEqual(["c"]);
    expect(r.canDrag).toBe(true);
  });

  it("without Shift: an already selected element keeps the selection (to drag them all)", () => {
    const r = selectionAfterPointerDown(sel("a", "b"), "b", false);
    expect([...r.selected].sort()).toEqual(["a", "b"]);
    expect(r.canDrag).toBe(true);
  });

  it("Shift adds an unselected element and allows dragging", () => {
    const r = selectionAfterPointerDown(sel("a"), "b", true);
    expect([...r.selected].sort()).toEqual(["a", "b"]);
    expect(r.canDrag).toBe(true);
  });

  it("Shift removes a selected element and does not drag", () => {
    const r = selectionAfterPointerDown(sel("a", "b"), "b", true);
    expect([...r.selected]).toEqual(["a"]);
    expect(r.canDrag).toBe(false);
  });
});

describe("selectionAfterRelease", () => {
  const sel = (...ids: string[]) => new Set(ids);

  it("a click (no drag) on one element of a multi-selection selects only it", () => {
    expect([...(selectionAfterRelease(sel("a", "b"), "b", false, false) ?? [])]).toEqual(["b"]);
  });

  it("changes nothing after a drag, with Shift, or for a single selection", () => {
    expect(selectionAfterRelease(sel("a", "b"), "b", false, true)).toBeNull();
    expect(selectionAfterRelease(sel("a", "b"), "b", true, false)).toBeNull();
    expect(selectionAfterRelease(sel("b"), "b", false, false)).toBeNull();
  });
});

describe("group units (an element plus its whole group)", () => {
  const sel = (...ids: string[]) => new Set(ids);

  it("a click on a grouped element selects the whole group", () => {
    const r = selectionAfterPointerDown(sel("x"), ["g1", "g2", "g3"], false);
    expect([...r.selected].sort()).toEqual(["g1", "g2", "g3"]);
    expect(r.canDrag).toBe(true);
  });

  it("Shift-click toggles the whole group", () => {
    const added = selectionAfterPointerDown(sel("x"), ["g1", "g2"], true);
    expect([...added.selected].sort()).toEqual(["g1", "g2", "x"]);
    const removed = selectionAfterPointerDown(sel("x", "g1", "g2"), ["g1", "g2"], true);
    expect([...removed.selected]).toEqual(["x"]);
    expect(removed.canDrag).toBe(false);
  });

  it("a partly selected group counts as unselected: Shift-click completes it", () => {
    const r = selectionAfterPointerDown(sel("g1"), ["g1", "g2"], true);
    expect([...r.selected].sort()).toEqual(["g1", "g2"]);
  });

  it("a click (no drag) on a group inside a larger selection selects only the group", () => {
    const next = selectionAfterRelease(sel("x", "g1", "g2"), ["g1", "g2"], false, false);
    expect([...(next ?? [])].sort()).toEqual(["g1", "g2"]);
    expect(selectionAfterRelease(sel("g1", "g2"), ["g1", "g2"], false, false)).toBeNull();
  });
});
