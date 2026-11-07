import { MIN_FONT_SIZE, createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import {
  MIN_TRANSFORM_SIZE_PX,
  elementFromNodeTransform,
  limitBoxSize,
  needsUniformScale,
  transformableIds,
  transformerSettings,
} from "./transform";
import type { NodeTransform } from "./transform";

// ---- A small 2D affine model of what Konva does --------------------------------------
// [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f (Konva's Transform layout).
type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const translate = (x: number, y: number): M => [1, 0, 0, 1, x, y];
const rotate = (rad: number): M => [
  Math.cos(rad),
  Math.sin(rad),
  -Math.sin(rad),
  Math.cos(rad),
  0,
  0,
];
const scale = (sx: number, sy: number): M => [sx, 0, 0, sy, 0, 0];
const apply = (m: M, p: { x: number; y: number }) => ({
  x: m[0] * p.x + m[2] * p.y + m[4],
  y: m[1] * p.x + m[3] * p.y + m[5],
});
const about = (p: { x: number; y: number }, m: M): M =>
  mul(translate(p.x, p.y), mul(m, translate(-p.x, -p.y)));

/** The node matrix Konva builds from an element's Group props (x, y = center, offset = half size). */
function matrixOf(el: CanvasElement): M {
  return mul(
    translate(el.x + el.width / 2, el.y + el.height / 2),
    mul(rotate(el.angle), translate(-el.width / 2, -el.height / 2)),
  );
}

/** Konva's decompose (Util Transform.decompose), after undoing the node offset. */
function decompose(m: M): NodeTransform & { skewX: number } {
  const [a, b, c, d, e, f] = m;
  const delta = a * d - b * c;
  const r = Math.hypot(a, b);
  const rotation = b > 0 ? Math.acos(a / r) : -Math.acos(a / r);
  return {
    x: e,
    y: f,
    rotation: (rotation * 180) / Math.PI,
    scaleX: r,
    scaleY: delta / r,
    skewX: (a * c + b * d) / delta,
  };
}

/** Applies a world transform `world` to the element's node the way Konva's Transformer does. */
function transformNode(el: CanvasElement, world: M) {
  const node = mul(world, matrixOf(el));
  // Konva decomposes the transform at the offset point, i.e. the element center.
  return decompose(mul(node, translate(el.width / 2, el.height / 2)));
}

/** Local reference points: the box corners, or the points of a line. */
function localPoints(el: CanvasElement) {
  if ((el.type === "line" || el.type === "arrow") && el.points) {
    return el.points.map(([x, y]) => ({ x, y }));
  }
  return [
    { x: 0, y: 0 },
    { x: el.width, y: 0 },
    { x: el.width, y: el.height },
    { x: 0, y: el.height },
  ];
}

/** The element data, drawn from scratch, must land exactly where the transformed node was drawn. */
function expectDataMatchesDrawn(before: CanvasElement, world: M, after: CanvasElement) {
  const drawn = localPoints(before).map((p) => apply(mul(world, matrixOf(before)), p));
  const fromData = localPoints(after).map((p) => apply(matrixOf(after), p));
  expect(fromData).toHaveLength(drawn.length);
  fromData.forEach((p, i) => {
    expect(p.x).toBeCloseTo(drawn[i]!.x, 6);
    expect(p.y).toBeCloseTo(drawn[i]!.y, 6);
  });
}

const rect = (extra: Partial<CanvasElement> = {}) =>
  createElement({
    type: "rectangle",
    x: 100,
    y: 50,
    width: 200,
    height: 100,
    ...extra,
  } as never) as CanvasElement;

// ---- Tests ----------------------------------------------------------------------------

describe("elementFromNodeTransform: single element", () => {
  it("resize from the bottom-right corner keeps the top-left in place", () => {
    const el = rect();
    const world = about({ x: 100, y: 50 }, scale(2, 1.5));
    const after = elementFromNodeTransform(el, transformNode(el, world));
    expect(after).toMatchObject({ x: 100, y: 50, width: 400, height: 150, angle: 0 });
    expectDataMatchesDrawn(el, world, after);
  });

  it("resize of a rotated element (in its own frame) keeps the data equal to the drawing", () => {
    const el = rect({ angle: Math.PI / 6 });
    // A single-node Transformer is rotated with the node, so it scales along the node's axes.
    const pivot = { x: 150, y: 80 };
    const world = about(pivot, mul(rotate(el.angle), mul(scale(1.7, 0.6), rotate(-el.angle))));
    const t = transformNode(el, world);
    expect(t.skewX).toBeCloseTo(0, 9);
    const after = elementFromNodeTransform(el, t);
    expect(after.angle).toBeCloseTo(Math.PI / 6, 9);
    expect(after.width).toBeCloseTo(340, 9);
    expect(after.height).toBeCloseTo(60, 9);
    expectDataMatchesDrawn(el, world, after);
  });

  it("rotation around the center changes only the angle", () => {
    const el = rect({ angle: 0.2 });
    const world = about({ x: 200, y: 100 }, rotate(Math.PI / 4));
    const after = elementFromNodeTransform(el, transformNode(el, world));
    expect(after.angle).toBeCloseTo(0.2 + Math.PI / 4, 9);
    for (const [key, value] of Object.entries({ x: 100, y: 50, width: 200, height: 100 })) {
      expect(after[key as "x"]).toBeCloseTo(value, 9);
    }
  });

  it("normalizes the angle to [0, 2pi)", () => {
    const el = rect();
    const after = elementFromNodeTransform(el, {
      x: 200,
      y: 100,
      scaleX: 1,
      scaleY: 1,
      rotation: -90,
    });
    expect(after.angle).toBeCloseTo((3 * Math.PI) / 2, 9);
  });

  it("keeps id and version (commit bumps them) and does not change the input", () => {
    const el = rect();
    const snapshot = JSON.stringify(el);
    const after = elementFromNodeTransform(el, {
      x: 300,
      y: 300,
      scaleX: 2,
      scaleY: 2,
      rotation: 0,
    });
    expect([after.id, after.version]).toEqual([el.id, el.version]);
    expect(JSON.stringify(el)).toBe(snapshot);
  });
});

describe("elementFromNodeTransform: text", () => {
  const text = () =>
    createElement({
      type: "text",
      x: 0,
      y: 0,
      width: 120,
      height: 25,
      fontSize: 20,
      text: "Hello",
    });

  it("scales the font size instead of stretching", () => {
    const after = elementFromNodeTransform(text(), {
      x: 120,
      y: 25,
      scaleX: 2,
      scaleY: 2,
      rotation: 0,
    });
    expect(after).toMatchObject({ fontSize: 40, width: 240, height: 50 });
  });

  it("never goes below the minimum font size", () => {
    expect(MIN_FONT_SIZE).toBe(8);
    const after = elementFromNodeTransform(text(), {
      x: 6,
      y: 1,
      scaleX: 0.1,
      scaleY: 0.1,
      rotation: 0,
    });
    expect(after).toMatchObject({ fontSize: 8 });
    expect(after.width).toBeCloseTo(48, 9);
    expect(after.height).toBeCloseTo(10, 9);
  });
});

describe("multi-select: each node gets its own transform", () => {
  it("a 90-degree rotated element resized unevenly: no skew, data equals the drawing", () => {
    const a = rect({ id: "a" });
    const b = rect({ id: "b", x: 400, angle: Math.PI / 2 });
    expect(needsUniformScale([a, b])).toBe(false);
    // Multi-node Transformer box is axis-aligned: stretch x2 horizontally from the left edge.
    const world = about({ x: 100, y: 0 }, scale(2, 1));
    for (const el of [a, b]) {
      const t = transformNode(el, world);
      expect(t.skewX).toBeCloseTo(0, 9);
      const after = elementFromNodeTransform(el, t);
      expectDataMatchesDrawn(el, world, after);
    }
    // The rotated one grew along its own y axis.
    const afterB = elementFromNodeTransform(b, transformNode(b, world));
    expect(afterB.width).toBeCloseTo(200, 9);
    expect(afterB.height).toBeCloseTo(200, 9);
  });

  it("angles differing by a non-multiple of 90 degrees: uneven scaling would skew, so it is forced uniform", () => {
    const a = rect({ id: "a" });
    const b = rect({ id: "b", x: 400, angle: Math.PI / 6 });
    expect(needsUniformScale([a, b])).toBe(true);
    // This is what uneven scaling would do to b: a skew our data cannot store.
    expect(Math.abs(transformNode(b, about({ x: 0, y: 0 }, scale(2, 1))).skewX)).toBeGreaterThan(
      0.1,
    );
    // With uniform scaling there is no skew and the data matches.
    const world = about({ x: 100, y: 50 }, scale(1.5, 1.5));
    for (const el of [a, b]) {
      const t = transformNode(el, world);
      expect(t.skewX).toBeCloseTo(0, 9);
      expectDataMatchesDrawn(el, world, elementFromNodeTransform(el, t));
    }
  });

  it("two elements at the SAME non-90 angle still skew (the multi-node box is axis-aligned)", () => {
    const a = rect({ id: "a", angle: Math.PI / 6 });
    const b = rect({ id: "b", x: 400, angle: Math.PI / 6 });
    expect(needsUniformScale([a, b])).toBe(true);
    expect(Math.abs(transformNode(a, about({ x: 0, y: 0 }, scale(2, 1))).skewX)).toBeGreaterThan(
      0.1,
    );
  });

  it("text in a multi-selection forces uniform scaling", () => {
    const t = createElement({ type: "text", text: "x", width: 10, height: 10 });
    expect(needsUniformScale([rect(), t])).toBe(true);
  });

  it("rotating the group rotates each element around the group center", () => {
    const a = rect({ id: "a" });
    const b = rect({ id: "b", x: 400, angle: 0.3 });
    const world = about({ x: 350, y: 100 }, rotate(Math.PI / 2));
    for (const el of [a, b]) {
      const after = elementFromNodeTransform(el, transformNode(el, world));
      expect(after.angle).toBeCloseTo(el.angle + Math.PI / 2, 9);
      expectDataMatchesDrawn(el, world, after);
    }
  });

  it("a horizontal (height 0) line scales and rotates with the group", () => {
    const line = createElement({
      type: "line",
      x: 0,
      y: 300,
      width: 200,
      height: 0,
      points: [
        [0, 0],
        [200, 0],
      ],
    });
    const world = about({ x: 0, y: 0 }, scale(1.5, 3));
    const after = elementFromNodeTransform(line, transformNode(line, world));
    expect(after.height).toBe(0);
    expect(after.width).toBeCloseTo(300, 9);
    expect(after.type === "line" && after.points).toEqual([
      [0, 0],
      [300, 0],
    ]);
    for (const v of [after.x, after.y, after.width, after.height])
      expect(Number.isFinite(v)).toBe(true);
    expectDataMatchesDrawn(line, world, after);

    const turned = about({ x: 100, y: 100 }, rotate(Math.PI / 3));
    expectDataMatchesDrawn(
      line,
      turned,
      elementFromNodeTransform(line, transformNode(line, turned)),
    );
  });
});

describe("transformableIds and transformerSettings", () => {
  const line = createElement({
    type: "line",
    id: "l",
    points: [
      [0, 0],
      [10, 0],
    ],
    width: 10,
  });
  const arrow = createElement({
    type: "arrow",
    id: "ar",
    points: [
      [0, 0],
      [10, 0],
    ],
    width: 10,
  });
  const text = createElement({ type: "text", id: "t", text: "x", width: 10, height: 10 });
  const image = createElement({ type: "image", id: "i", width: 40, height: 20 });

  it("a single line or arrow uses endpoint handles, not the Transformer", () => {
    expect(transformableIds([line])).toEqual([]);
    expect(transformableIds([arrow])).toEqual([]);
  });

  it("shapes, text and (in a multi-selection) lines are attached", () => {
    expect(transformableIds([rect({ id: "r" })])).toEqual(["r"]);
    expect(transformableIds([text])).toEqual(["t"]);
    expect(transformableIds([rect({ id: "r" }), line, arrow])).toEqual(["r", "l", "ar"]);
  });

  it("single shape: all 8 anchors, ratio kept only with Shift", () => {
    expect(transformerSettings([rect()])).toEqual({
      keepRatio: false,
      enabledAnchors: expect.arrayContaining(["top-center", "middle-left", "top-left"]),
    });
    expect(transformerSettings([rect()]).enabledAnchors).toHaveLength(8);
  });

  it("single text: corner anchors only, ratio always kept", () => {
    expect(transformerSettings([text])).toEqual({
      keepRatio: true,
      enabledAnchors: ["top-left", "top-right", "bottom-left", "bottom-right"],
    });
  });

  it("single image: corner anchors only, ratio always kept", () => {
    expect(transformableIds([image])).toEqual(["i"]);
    expect(transformerSettings([image])).toEqual({
      keepRatio: true,
      enabledAnchors: ["top-left", "top-right", "bottom-left", "bottom-right"],
    });
  });

  it("multi-selection with an image: uniform scaling, all anchors", () => {
    const settings = transformerSettings([rect(), image]);
    expect(settings.keepRatio).toBe(true);
    expect(settings.enabledAnchors).toHaveLength(8);
  });

  it("multi-selection: ratio forced when scaling could skew", () => {
    expect(transformerSettings([rect(), rect({ angle: Math.PI / 2 })]).keepRatio).toBe(false);
    expect(transformerSettings([rect(), rect({ angle: 0.5 })]).keepRatio).toBe(true);
    expect(transformerSettings([rect(), text]).keepRatio).toBe(true);
  });
});

describe("limitBoxSize", () => {
  const box = (width: number, height: number) => ({ x: 0, y: 0, width, height, rotation: 0 });

  it("keeps the old box when the new one would be under 4 px on screen", () => {
    expect(MIN_TRANSFORM_SIZE_PX).toBe(4);
    expect(limitBoxSize(box(50, 50), box(3, 50))).toEqual(box(50, 50));
    expect(limitBoxSize(box(50, 50), box(50, 3.9))).toEqual(box(50, 50));
    expect(limitBoxSize(box(50, 50), box(4, 4))).toEqual(box(4, 4));
  });

  it("allows a box that is already thin on one axis (e.g. horizontal lines) to change", () => {
    expect(limitBoxSize(box(100, 0), box(150, 0))).toEqual(box(150, 0));
    expect(limitBoxSize(box(100, 0), box(3, 0))).toEqual(box(100, 0));
  });
});
