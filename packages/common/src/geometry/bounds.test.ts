import { describe, expect, it } from "vitest";
import { boxesIntersect, expandBounds, getElementBounds, getSelectionBounds } from "./bounds.js";
import type { Bounds } from "./bounds.js";
import { createElement } from "../elements/element-factory.js";

function expectBounds(actual: Bounds | null, expected: Bounds) {
  expect(actual).not.toBeNull();
  for (const key of ["minX", "minY", "maxX", "maxY"] as const) {
    expect(actual?.[key]).toBeCloseTo(expected[key], 9);
  }
}

const rect = (angle = 0) =>
  createElement({ type: "rectangle", x: 100, y: 100, width: 200, height: 100, angle });

describe("getElementBounds", () => {
  it("is the box itself when not rotated", () => {
    expectBounds(getElementBounds(rect()), { minX: 100, minY: 100, maxX: 300, maxY: 200 });
  });

  it("swaps width and height at 90 degrees, around the center", () => {
    // Center (200, 150); rotated size 100 x 200.
    expectBounds(getElementBounds(rect(Math.PI / 2)), {
      minX: 150,
      minY: 50,
      maxX: 250,
      maxY: 250,
    });
  });

  it("grows a rotated rectangle by its rotated corners", () => {
    const half = (Math.SQRT2 / 2) * 150; // (100 + 200) / 2 * sin45, per axis
    expectBounds(getElementBounds(rect(Math.PI / 4)), {
      minX: 200 - half,
      minY: 150 - half,
      maxX: 200 + half,
      maxY: 150 + half,
    });
  });

  it("uses the vertices for a rotated diamond (tighter than its box)", () => {
    const d = createElement({
      type: "diamond",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      angle: Math.PI / 4,
    });
    // A square diamond rotated 45 degrees becomes an axis-aligned square of side 100/sqrt2.
    const half = 50 / Math.SQRT2;
    expectBounds(getElementBounds(d), {
      minX: 50 - half,
      minY: 50 - half,
      maxX: 50 + half,
      maxY: 50 + half,
    });
  });

  it("is exact for a rotated ellipse", () => {
    const e = createElement({
      type: "ellipse",
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      angle: Math.PI / 2,
    });
    expectBounds(getElementBounds(e), { minX: 50, minY: -50, maxX: 150, maxY: 150 });
    const e45 = { ...e, angle: Math.PI / 4 };
    const half = Math.sqrt((100 * Math.SQRT1_2) ** 2 + (50 * Math.SQRT1_2) ** 2);
    expectBounds(getElementBounds(e45), {
      minX: 100 - half,
      minY: 50 - half,
      maxX: 100 + half,
      maxY: 50 + half,
    });
  });

  it("uses the points of a line, rotated around the box center", () => {
    const line = createElement({
      type: "line",
      x: 10,
      y: 20,
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
    });
    expectBounds(getElementBounds(line), { minX: 10, minY: 20, maxX: 110, maxY: 20 });
    expectBounds(getElementBounds({ ...line, angle: Math.PI / 2 }), {
      minX: 60,
      minY: -30,
      maxX: 60,
      maxY: 70,
    });
  });

  it("handles an element with zero size", () => {
    const dot = createElement({ type: "rectangle", x: 5, y: 6 });
    expectBounds(getElementBounds(dot), { minX: 5, minY: 6, maxX: 5, maxY: 6 });
  });
});

describe("boxesIntersect", () => {
  const a: Bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

  it("is true for overlapping, touching and nested boxes", () => {
    expect(boxesIntersect(a, { minX: 5, minY: 5, maxX: 15, maxY: 15 })).toBe(true);
    expect(boxesIntersect(a, { minX: 10, minY: 0, maxX: 20, maxY: 10 })).toBe(true);
    expect(boxesIntersect(a, { minX: 2, minY: 2, maxX: 3, maxY: 3 })).toBe(true);
    expect(boxesIntersect({ minX: 2, minY: 2, maxX: 3, maxY: 3 }, a)).toBe(true);
  });

  it("is false for boxes apart on either axis", () => {
    expect(boxesIntersect(a, { minX: 11, minY: 0, maxX: 20, maxY: 10 })).toBe(false);
    expect(boxesIntersect(a, { minX: 0, minY: -9, maxX: 10, maxY: -1 })).toBe(false);
  });
});

describe("expandBounds", () => {
  it("grows the box by a margin on every side", () => {
    expect(expandBounds({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 2)).toEqual({
      minX: -2,
      minY: -2,
      maxX: 12,
      maxY: 12,
    });
  });
});

describe("getSelectionBounds", () => {
  it("is null for no elements", () => {
    expect(getSelectionBounds([])).toBeNull();
  });

  it("is the element's bounds for one element", () => {
    expectBounds(getSelectionBounds([rect()]), { minX: 100, minY: 100, maxX: 300, maxY: 200 });
  });

  it("is the union of the bounds for several elements", () => {
    const other = createElement({ type: "ellipse", x: -50, y: 150, width: 20, height: 400 });
    expectBounds(getSelectionBounds([rect(), other]), {
      minX: -50,
      minY: 100,
      maxX: 300,
      maxY: 550,
    });
  });
});
