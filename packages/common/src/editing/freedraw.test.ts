import { describe, expect, it } from "vitest";
import {
  FREEDRAW_MIN_DISTANCE_PX,
  FREEDRAW_SIMPLIFY_PX,
  MAX_FREEDRAW_POINTS,
  normalizeFreedraw,
  shouldAddFreedrawPoint,
  simplifyPoints,
} from "./freedraw.js";
import type { Point } from "../geometry/viewport.js";

const p = (x: number, y: number): Point => ({ x, y });

describe("simplifyPoints", () => {
  it("returns zero, one or two points unchanged (as copies)", () => {
    expect(simplifyPoints([], 1)).toEqual([]);
    expect(simplifyPoints([p(1, 2)], 1)).toEqual([p(1, 2)]);
    const two = [p(0, 0), p(5, 5)];
    const result = simplifyPoints(two, 1);
    expect(result).toEqual(two);
    expect(result).not.toBe(two);
  });

  it("collapses collinear points to the two endpoints", () => {
    const line = [p(0, 0), p(1, 1), p(2, 2), p(3, 3), p(10, 10)];
    expect(simplifyPoints(line, 0.1)).toEqual([p(0, 0), p(10, 10)]);
  });

  it("keeps a corner farther than the tolerance", () => {
    const corner = [p(0, 0), p(5, 0.2), p(10, 0), p(10, 10)];
    expect(simplifyPoints(corner, 1)).toEqual([p(0, 0), p(10, 0), p(10, 10)]);
  });

  it("drops a point exactly at the tolerance and keeps one just over it", () => {
    expect(simplifyPoints([p(0, 0), p(5, 1), p(10, 0)], 1)).toEqual([p(0, 0), p(10, 0)]);
    expect(simplifyPoints([p(0, 0), p(5, 1.01), p(10, 0)], 1)).toEqual([
      p(0, 0),
      p(5, 1.01),
      p(10, 0),
    ]);
  });

  it("keeps the shape of a closed loop (first point equals last)", () => {
    const loop = [p(0, 0), p(10, 0), p(10, 10), p(0, 10), p(0, 0)];
    expect(simplifyPoints(loop, 1)).toEqual(loop);
  });

  it("always keeps the first and last points", () => {
    const wiggle = Array.from({ length: 50 }, (_, i) => p(i, Math.sin(i) * 0.1));
    const result = simplifyPoints(wiggle, 0.5);
    expect(result[0]).toEqual(wiggle[0]);
    expect(result[result.length - 1]).toEqual(wiggle[wiggle.length - 1]);
    expect(result).toHaveLength(2);
  });

  it("does not mutate the input", () => {
    const input = [p(0, 0), p(1, 1), p(2, 0)];
    const copy = input.map((q) => ({ ...q }));
    simplifyPoints(input, 5);
    expect(input).toEqual(copy);
  });

  it("handles long strokes without deep recursion", () => {
    const long = Array.from({ length: MAX_FREEDRAW_POINTS }, (_, i) => p(i, (i % 2) * 3));
    expect(simplifyPoints(long, 1)).toHaveLength(MAX_FREEDRAW_POINTS);
  });
});

describe("normalizeFreedraw", () => {
  it("returns the bounding box and points relative to its top-left", () => {
    expect(normalizeFreedraw([p(10, 20), p(4, 30), p(14, 25)])).toEqual({
      x: 4,
      y: 20,
      width: 10,
      height: 10,
      points: [
        [6, 0],
        [0, 10],
        [10, 5],
      ],
    });
  });

  it("handles negative coordinates", () => {
    expect(normalizeFreedraw([p(-5, -5), p(-1, -2)])).toEqual({
      x: -5,
      y: -5,
      width: 4,
      height: 3,
      points: [
        [0, 0],
        [4, 3],
      ],
    });
  });

  it("gives a single point a zero-size box", () => {
    expect(normalizeFreedraw([p(3, 4)])).toEqual({
      x: 3,
      y: 4,
      width: 0,
      height: 0,
      points: [[0, 0]],
    });
  });
});

describe("shouldAddFreedrawPoint (screen px, divided by the zoom)", () => {
  const min = FREEDRAW_MIN_DISTANCE_PX;

  it.each([0.1, 1, 10])("at zoom %s skips points under 1.5 screen px", (scale) => {
    const sceneMin = min / scale;
    expect(shouldAddFreedrawPoint(p(0, 0), p(sceneMin * 0.99, 0), scale)).toBe(false);
    expect(shouldAddFreedrawPoint(p(0, 0), p(sceneMin, 0), scale)).toBe(true);
    expect(shouldAddFreedrawPoint(p(0, 0), p(0, sceneMin * 1.5), scale)).toBe(true);
  });

  it("at 10% a 10 scene px step is skipped (1 screen px); at 1000% 0.2 is kept", () => {
    expect(shouldAddFreedrawPoint(p(0, 0), p(10, 0), 0.1)).toBe(false);
    expect(shouldAddFreedrawPoint(p(0, 0), p(0.2, 0), 10)).toBe(true);
  });
});

describe("simplify tolerance is 1 screen px", () => {
  it.each([0.1, 1, 10])("at zoom %s drops a 0.9 px bump and keeps a 1.1 px one", (scale) => {
    const tolerance = FREEDRAW_SIMPLIFY_PX / scale;
    const bump = (screenPx: number) => [
      p(0, 0),
      p(50 / scale, screenPx / scale),
      p(100 / scale, 0),
    ];
    expect(simplifyPoints(bump(0.9), tolerance)).toHaveLength(2);
    expect(simplifyPoints(bump(1.1), tolerance)).toHaveLength(3);
  });
});
