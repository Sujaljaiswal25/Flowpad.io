import { describe, expect, it } from "vitest";
import { localToScene } from "../geometry/bounds.js";
import { createElement } from "../elements/element-factory.js";
import { linearPointsInScene, moveLinearPoint } from "./linear-edit.js";

const line = (angle = 0) =>
  createElement({
    type: "line",
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    angle,
    points: [
      [0, 100],
      [200, 0],
    ],
  });

function expectClose(a: { x: number; y: number }, b: { x: number; y: number }) {
  expect(a.x).toBeCloseTo(b.x, 9);
  expect(a.y).toBeCloseTo(b.y, 9);
}

describe("linearPointsInScene", () => {
  it("returns the points in scene coordinates", () => {
    expect(linearPointsInScene(line())).toEqual([
      { x: 100, y: 200 },
      { x: 300, y: 100 },
    ]);
  });

  it("applies the rotation around the box center", () => {
    const rotated = line(Math.PI);
    const [a, b] = linearPointsInScene(rotated);
    // 180 degrees around (200, 150) swaps the ends.
    expectClose(a!, { x: 300, y: 100 });
    expectClose(b!, { x: 100, y: 200 });
  });
});

describe("moveLinearPoint", () => {
  it("moves the end point and rebuilds a normalized box", () => {
    const moved = moveLinearPoint(line(), 1, { x: 50, y: 300 });
    expect(moved).toMatchObject({ x: 50, y: 200, width: 50, height: 100, angle: 0 });
    expect(moved.points).toEqual([
      [50, 0],
      [0, 100],
    ]);
  });

  it("moves the start point and keeps the other end in place", () => {
    const moved = moveLinearPoint(line(), 0, { x: 300, y: 300 });
    const [a, b] = linearPointsInScene(moved);
    expect(a).toEqual({ x: 300, y: 300 });
    expect(b).toEqual({ x: 300, y: 100 });
    expect(moved.width).toBe(0);
  });

  it("folds the rotation into the points (angle becomes 0, the drawing does not change)", () => {
    const rotated = line(Math.PI / 3);
    const [, fixedEnd] = linearPointsInScene(rotated);
    const moved = moveLinearPoint(rotated, 0, { x: 0, y: 0 });
    expect(moved.angle).toBe(0);
    const [a, b] = linearPointsInScene(moved);
    expectClose(a!, { x: 0, y: 0 });
    expectClose(b!, fixedEnd!);
  });

  it("keeps the middle points of a multi-point line where they are", () => {
    const poly = createElement({
      type: "arrow",
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      points: [
        [0, 0],
        [50, 50],
        [100, 0],
      ],
    });
    const moved = moveLinearPoint(poly, 2, { x: 200, y: -20 });
    const scene = linearPointsInScene(moved);
    expect(scene).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
      { x: 200, y: -20 },
    ]);
    expect(moved).toMatchObject({ x: 0, y: -20, width: 200, height: 70 });
  });

  it("keeps id, version and other fields, and every point inside the box", () => {
    const original = line(0.7);
    const moved = moveLinearPoint(original, 1, { x: -40, y: 12 });
    expect(moved.id).toBe(original.id);
    expect(moved.version).toBe(original.version);
    expect(moved.strokeColor).toBe(original.strokeColor);
    for (const [px, py] of moved.points ?? []) {
      expect(px).toBeGreaterThanOrEqual(0);
      expect(py).toBeGreaterThanOrEqual(0);
      expect(px).toBeLessThanOrEqual(moved.width);
      expect(py).toBeLessThanOrEqual(moved.height);
    }
  });

  it("agrees with localToScene for an untouched point", () => {
    const rotated = line(1.1);
    const moved = moveLinearPoint(rotated, 1, { x: 400, y: 400 });
    const expectedStart = localToScene(rotated, { x: 0, y: 100 });
    expectClose(linearPointsInScene(moved)[0]!, expectedStart);
  });
});
