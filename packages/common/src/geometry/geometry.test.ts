import { describe, expect, it } from "vitest";
import {
  ARROWHEAD_ANGLE,
  CONTAINER_TEXT_PADDING,
  arrowheadSize,
  getArrowheadPoints,
  getContainerTextBox,
  getDiamondPoints,
  getElementCenter,
  getPolylineMidpoint,
} from "./geometry.js";
import type { Point } from "./viewport.js";

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });

function expectClose(actual: Point | null, expected: Point) {
  expect(actual).not.toBeNull();
  expect(actual?.x).toBeCloseTo(expected.x, 9);
  expect(actual?.y).toBeCloseTo(expected.y, 9);
}

describe("getElementCenter", () => {
  it("returns the center of the box in scene coordinates", () => {
    expect(getElementCenter(box(10, 20, 100, 50))).toEqual({ x: 60, y: 45 });
    expect(getElementCenter(box(-40, 0, 0, 0))).toEqual({ x: -40, y: 0 });
  });
});

describe("getDiamondPoints", () => {
  it("returns the edge midpoints top, right, bottom, left, local to the box", () => {
    expect(getDiamondPoints(box(500, 500, 100, 60))).toEqual([
      { x: 50, y: 0 },
      { x: 100, y: 30 },
      { x: 50, y: 60 },
      { x: 0, y: 30 },
    ]);
  });

  it("collapses to one point for an empty box", () => {
    for (const p of getDiamondPoints(box(0, 0, 0, 0))) expect(p).toEqual({ x: 0, y: 0 });
  });
});

describe("getContainerTextBox", () => {
  it("rectangle: the box minus padding on each side", () => {
    const p = CONTAINER_TEXT_PADDING;
    expect(getContainerTextBox({ type: "rectangle", ...box(0, 0, 200, 100) })).toEqual({
      x: p,
      y: p,
      width: 200 - 2 * p,
      height: 100 - 2 * p,
    });
  });

  it("ellipse: the inscribed rectangle, centered", () => {
    const r = getContainerTextBox({ type: "ellipse", ...box(0, 0, 200, 100) });
    expect(r.width).toBeCloseTo(200 * Math.SQRT1_2, 9);
    expect(r.height).toBeCloseTo(100 * Math.SQRT1_2, 9);
    expect(r.x + r.width / 2).toBeCloseTo(100, 9);
    expect(r.y + r.height / 2).toBeCloseTo(50, 9);
  });

  it("diamond: the inscribed rectangle (half size), centered", () => {
    expect(getContainerTextBox({ type: "diamond", ...box(0, 0, 200, 100) })).toEqual({
      x: 50,
      y: 25,
      width: 100,
      height: 50,
    });
  });

  it("never returns a negative size for tiny boxes", () => {
    const r = getContainerTextBox({ type: "rectangle", ...box(0, 0, 6, 4) });
    expect(r.width).toBe(0);
    expect(r.height).toBe(0);
    expect(r.x).toBe(3);
    expect(r.y).toBe(2);
  });

  it("other types use the whole box", () => {
    expect(getContainerTextBox({ type: "text", ...box(0, 0, 80, 20) })).toEqual(box(0, 0, 80, 20));
  });
});

describe("getPolylineMidpoint", () => {
  it("returns the middle of a straight line", () => {
    expect(
      getPolylineMidpoint([
        [0, 0],
        [100, 50],
      ]),
    ).toEqual({ x: 50, y: 25 });
  });

  it("measures along the path, not between the endpoints", () => {
    // Total length 100 + 100; the halfway point is the corner.
    expectClose(
      getPolylineMidpoint([
        [0, 0],
        [100, 0],
        [100, 100],
      ]),
      { x: 100, y: 0 },
    );
    // Total length 30 + 10; halfway (20) lies on the first segment.
    expectClose(
      getPolylineMidpoint([
        [0, 0],
        [30, 0],
        [30, 10],
      ]),
      { x: 20, y: 0 },
    );
  });

  it("handles a single point, repeated points and an empty list", () => {
    expect(getPolylineMidpoint([[7, 8]])).toEqual({ x: 7, y: 8 });
    expect(
      getPolylineMidpoint([
        [5, 5],
        [5, 5],
      ]),
    ).toEqual({ x: 5, y: 5 });
    expect(getPolylineMidpoint([])).toBeNull();
  });
});

describe("getArrowheadPoints", () => {
  const right: [number, number][] = [
    [0, 0],
    [100, 0],
  ];

  it("sizes the head as max(20, 6 x strokeWidth)", () => {
    expect(arrowheadSize(1)).toBe(20);
    expect(arrowheadSize(2)).toBe(20);
    expect(arrowheadSize(4)).toBe(24);
  });

  it("puts the tip at the end point, with wings behind it at +-30 degrees", () => {
    const head = getArrowheadPoints(right, "end", "arrow", 2);
    const size = arrowheadSize(2);
    expect(head?.closed).toBe(false);
    expect(head?.points).toHaveLength(3);
    const [wingA, tip, wingB] = head?.points ?? [];
    expectClose(tip ?? null, { x: 100, y: 0 });
    expectClose(wingA ?? null, {
      x: 100 - size * Math.cos(ARROWHEAD_ANGLE),
      y: -size * Math.sin(ARROWHEAD_ANGLE),
    });
    expectClose(wingB ?? null, {
      x: 100 - size * Math.cos(ARROWHEAD_ANGLE),
      y: size * Math.sin(ARROWHEAD_ANGLE),
    });
  });

  it("triangle heads are closed; open arrow heads are not", () => {
    expect(getArrowheadPoints(right, "end", "triangle", 2)?.closed).toBe(true);
    expect(getArrowheadPoints(right, "end", "arrow", 2)?.closed).toBe(false);
  });

  it("points backwards along the first segment at the start", () => {
    const head = getArrowheadPoints(right, "start", "arrow", 2);
    const [wingA, tip] = head?.points ?? [];
    expectClose(tip ?? null, { x: 0, y: 0 });
    expect(wingA?.x).toBeGreaterThan(0);
  });

  it("follows the direction of the last segment", () => {
    const up = getArrowheadPoints(
      [
        [0, 100],
        [0, 0],
      ],
      "end",
      "arrow",
      2,
    );
    const [wingA, tip, wingB] = up?.points ?? [];
    expectClose(tip ?? null, { x: 0, y: 0 });
    expect(wingA?.y).toBeGreaterThan(0);
    expect(wingB?.y).toBeGreaterThan(0);
    expect(wingA?.y).toBeCloseTo(wingB?.y ?? Number.NaN, 9);
  });

  it("skips repeated points at the tip", () => {
    const head = getArrowheadPoints(
      [
        [0, 0],
        [100, 0],
        [100, 0],
      ],
      "end",
      "arrow",
      2,
    );
    const [wingA] = head?.points ?? [];
    expect(wingA?.x).toBeLessThan(100);
  });

  it("returns null when there is no direction", () => {
    expect(getArrowheadPoints([[5, 5]], "end", "arrow", 2)).toBeNull();
    expect(
      getArrowheadPoints(
        [
          [5, 5],
          [5, 5],
        ],
        "end",
        "arrow",
        2,
      ),
    ).toBeNull();
    expect(getArrowheadPoints([], "start", "triangle", 2)).toBeNull();
  });
});
