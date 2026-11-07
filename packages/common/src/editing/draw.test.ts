import { describe, expect, it } from "vitest";
import { MIN_DRAW_SIZE_PX, boxFromDrag, isTooSmall, linearFromPoints, snapAngle } from "./draw.js";
import type { Point } from "../geometry/viewport.js";

function expectClose(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
}

describe("boxFromDrag", () => {
  const start = { x: 100, y: 100 };

  it("normalizes every drag direction to a non-negative box", () => {
    expect(boxFromDrag(start, { x: 150, y: 130 }, false)).toEqual({
      x: 100,
      y: 100,
      width: 50,
      height: 30,
    });
    expect(boxFromDrag(start, { x: 50, y: 130 }, false)).toEqual({
      x: 50,
      y: 100,
      width: 50,
      height: 30,
    });
    expect(boxFromDrag(start, { x: 150, y: 70 }, false)).toEqual({
      x: 100,
      y: 70,
      width: 50,
      height: 30,
    });
    expect(boxFromDrag(start, { x: 50, y: 70 }, false)).toEqual({
      x: 50,
      y: 70,
      width: 50,
      height: 30,
    });
  });

  it("keeps a square using the larger side, extending in the drag direction", () => {
    expect(boxFromDrag(start, { x: 150, y: 120 }, true)).toEqual({
      x: 100,
      y: 100,
      width: 50,
      height: 50,
    });
    expect(boxFromDrag(start, { x: 80, y: 160 }, true)).toEqual({
      x: 40,
      y: 100,
      width: 60,
      height: 60,
    });
    expect(boxFromDrag(start, { x: 130, y: 20 }, true)).toEqual({
      x: 100,
      y: 20,
      width: 80,
      height: 80,
    });
    expect(boxFromDrag(start, { x: 60, y: 90 }, true)).toEqual({
      x: 60,
      y: 60,
      width: 40,
      height: 40,
    });
  });

  it("returns an empty box for no movement", () => {
    expect(boxFromDrag(start, start, false)).toEqual({ x: 100, y: 100, width: 0, height: 0 });
    expect(boxFromDrag(start, start, true)).toEqual({ x: 100, y: 100, width: 0, height: 0 });
  });
});

describe("snapAngle", () => {
  const start = { x: 0, y: 0 };
  const polar = (deg: number, length = 100) => ({
    x: length * Math.cos((deg * Math.PI) / 180),
    y: length * Math.sin((deg * Math.PI) / 180),
  });

  it.each([
    [0, 0],
    [7, 0],
    [8, 15],
    [44, 45],
    [-7, 0],
    [-8, -15],
    [97, 90],
    [178, 180],
    [-100, -105],
  ])("snaps %s degrees to %s degrees, keeping the length", (input, expected) => {
    expectClose(snapAngle(start, polar(input)), polar(expected));
  });

  it("works from any start point", () => {
    expectClose(snapAngle({ x: 10, y: 20 }, { x: 110, y: 27 }), {
      x: 10 + Math.hypot(100, 7),
      y: 20,
    });
  });

  it("returns the end point unchanged when it equals the start", () => {
    expect(snapAngle({ x: 5, y: 5 }, { x: 5, y: 5 })).toEqual({ x: 5, y: 5 });
  });
});

describe("linearFromPoints", () => {
  it("puts x, y at the bounding box top-left with points relative to it", () => {
    expect(linearFromPoints({ x: 100, y: 200 }, { x: 160, y: 170 })).toEqual({
      x: 100,
      y: 170,
      width: 60,
      height: 30,
      points: [
        [0, 30],
        [60, 0],
      ],
    });
  });

  it("handles dragging up and to the left", () => {
    expect(linearFromPoints({ x: 50, y: 50 }, { x: 10, y: 20 })).toEqual({
      x: 10,
      y: 20,
      width: 40,
      height: 30,
      points: [
        [40, 30],
        [0, 0],
      ],
    });
  });

  it("allows a zero height for a horizontal line", () => {
    expect(linearFromPoints({ x: 0, y: 5 }, { x: 80, y: 5 })).toMatchObject({
      width: 80,
      height: 0,
    });
  });

  it("keeps every point inside the box", () => {
    const r = linearFromPoints({ x: -30, y: 12 }, { x: 45, y: -60 });
    for (const [px, py] of r.points) {
      expect(px).toBeGreaterThanOrEqual(0);
      expect(py).toBeGreaterThanOrEqual(0);
      expect(px).toBeLessThanOrEqual(r.width);
      expect(py).toBeLessThanOrEqual(r.height);
    }
  });
});

describe("isTooSmall", () => {
  it("uses 3 px on screen", () => {
    expect(MIN_DRAW_SIZE_PX).toBe(3);
    expect(isTooSmall(2.9, 2.9, 1)).toBe(true);
    expect(isTooSmall(3, 0, 1)).toBe(false);
  });

  it("depends on the zoom level", () => {
    // 20 scene units at 10% zoom is 2 px on screen.
    expect(isTooSmall(20, 20, 0.1)).toBe(true);
    // 1 scene unit at 400% zoom is 4 px on screen.
    expect(isTooSmall(1, 1, 4)).toBe(false);
  });

  it("keeps thin but long shapes", () => {
    expect(isTooSmall(200, 0, 1)).toBe(false);
    expect(isTooSmall(0, 50, 1)).toBe(false);
  });
});
