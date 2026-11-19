import { describe, expect, it } from "vitest";
import {
  BINDING_DISTANCE_PX,
  arrowsBoundTo,
  bindingFromPoint,
  endpointBinding,
  findBindingTarget,
  getAnchorPoint,
  isBindable,
  nearestOutlinePoint,
  recomputeBoundArrows,
  unbindMovedArrows,
} from "./binding.js";
import type { BindableElement } from "./binding.js";
import { localToScene } from "./bounds.js";
import { sceneToLocal as sceneToLocalOf } from "./hit-test.js";
import { createElement } from "../elements/element-factory.js";
import type { CanvasElement, ElementOfType } from "../index.js";
import { linearPointsInScene } from "../editing/linear-edit.js";
import type { Point } from "./viewport.js";

const DEG = Math.PI / 180;
const ANGLES = [0, 30, 90];

function close(a: Point, b: Point, digits = 6) {
  expect(a.x).toBeCloseTo(b.x, digits);
  expect(a.y).toBeCloseTo(b.y, digits);
}

const rect = (input: Partial<ElementOfType<"rectangle">> = {}) =>
  createElement({ type: "rectangle", id: "r", x: 100, y: 100, width: 200, height: 100, ...input });
const ellipse = (input: Partial<ElementOfType<"ellipse">> = {}) =>
  createElement({ type: "ellipse", id: "e", x: 100, y: 100, width: 200, height: 100, ...input });
const diamond = (input: Partial<ElementOfType<"diamond">> = {}) =>
  createElement({ type: "diamond", id: "d", x: 100, y: 100, width: 200, height: 100, ...input });

function arrow(
  from: Point,
  to: Point,
  input: Partial<ElementOfType<"arrow">> = {},
): ElementOfType<"arrow"> {
  const x = Math.min(from.x, to.x);
  const y = Math.min(from.y, to.y);
  return createElement({
    type: "arrow",
    id: "a",
    x,
    y,
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
    points: [
      [from.x - x, from.y - y],
      [to.x - x, to.y - y],
    ],
    endArrowhead: "arrow",
    ...input,
  });
}

/** Expected outline point given in the local frame, checked for every rotation. */
function expectNearest(
  make: (angle: number) => BindableElement,
  localPoint: Point,
  localExpected: Point,
  distance: number,
) {
  for (const degrees of ANGLES) {
    const el = make(degrees * DEG);
    const result = nearestOutlinePoint(el, localToScene(el, localPoint));
    close(result.point, localToScene(el, localExpected));
    expect(result.distance).toBeCloseTo(distance, 6);
  }
}

describe("isBindable", () => {
  it("only live, unlocked rectangles, ellipses and diamonds", () => {
    expect(isBindable(rect())).toBe(true);
    expect(isBindable(ellipse())).toBe(true);
    expect(isBindable(diamond())).toBe(true);
    expect(isBindable(rect({ locked: true }))).toBe(false);
    expect(isBindable(rect({ isDeleted: true }))).toBe(false);
    for (const type of ["text", "image", "line", "arrow", "freedraw"] as const) {
      expect(isBindable(createElement({ type }))).toBe(false);
    }
  });
});

describe("nearestOutlinePoint: rectangle (at 0, 30 and 90 degrees)", () => {
  const make = (angle: number) => rect({ angle });

  it("outside: the nearest edge point", () => {
    expectNearest(make, { x: 50, y: -20 }, { x: 50, y: 0 }, 20);
    expectNearest(make, { x: 230, y: 40 }, { x: 200, y: 40 }, 30);
  });

  it("outside a corner: the corner", () => {
    expectNearest(make, { x: 203, y: -4 }, { x: 200, y: 0 }, 5);
  });

  it("inside: the nearest edge", () => {
    expectNearest(make, { x: 190, y: 50 }, { x: 200, y: 50 }, 10);
    expectNearest(make, { x: 60, y: 95 }, { x: 60, y: 100 }, 5);
  });

  it("on the outline: the point itself", () => {
    expectNearest(make, { x: 0, y: 30 }, { x: 0, y: 30 }, 0);
  });
});

describe("nearestOutlinePoint: rounded rectangle follows the rounded corners", () => {
  const make = (angle: number) => rect({ angle, roundness: 20 });

  it("near a corner: on the corner arc, not the sharp corner", () => {
    // Arc center (20, 20), radius 20; the point lies on the diagonal outside it.
    const p = { x: -10, y: -10 };
    const toCenter = Math.hypot(30, 30);
    const onArc = { x: 20 - 20 * Math.SQRT1_2, y: 20 - 20 * Math.SQRT1_2 };
    expectNearest(make, p, onArc, toCenter - 20);
  });

  it("along a straight side: the side", () => {
    expectNearest(make, { x: 100, y: -8 }, { x: 100, y: 0 }, 8);
  });

  it("inside near a corner: still on the arc", () => {
    const p = { x: 10, y: 10 };
    const onArc = { x: 20 - 20 * Math.SQRT1_2, y: 20 - 20 * Math.SQRT1_2 };
    expectNearest(make, p, onArc, 20 - Math.hypot(10, 10));
  });

  it("the radius is clamped to half the shorter side, as Konva draws it", () => {
    // roundness 500 on a 200 x 100 box: radius 50 (a stadium).
    const el = rect({ roundness: 500 });
    const result = nearestOutlinePoint(el, localToScene(el, { x: -50, y: 50 }));
    close(result.point, localToScene(el, { x: 0, y: 50 }));
    expect(result.distance).toBeCloseTo(50, 6);
  });
});

describe("nearestOutlinePoint: ellipse", () => {
  const make = (angle: number) => ellipse({ angle });

  it("on the axes", () => {
    expectNearest(make, { x: 100, y: -30 }, { x: 100, y: 0 }, 30);
    expectNearest(make, { x: 250, y: 50 }, { x: 200, y: 50 }, 50);
    expectNearest(make, { x: 100, y: 40 }, { x: 100, y: 0 }, 40);
  });

  it("is the true nearest point (the offset is normal to the ellipse), checked by brute force", () => {
    const el = ellipse({ angle: 30 * DEG });
    const a = 100;
    const b = 50;
    for (const local of [
      { x: 300, y: 160 },
      { x: 20, y: 25 },
      { x: 150, y: 60 },
      { x: -40, y: 90 },
    ]) {
      const result = nearestOutlinePoint(el, localToScene(el, local));
      let best = Infinity;
      for (let i = 0; i < 20000; i++) {
        const t = (i / 20000) * 2 * Math.PI;
        best = Math.min(
          best,
          Math.hypot(local.x - (a + a * Math.cos(t)), local.y - (b + b * Math.sin(t))),
        );
      }
      // Never worse than a fine sampling of the outline (sampling error is about 0.01).
      expect(result.distance).toBeLessThanOrEqual(best + 1e-9);
      expect(result.distance).toBeGreaterThan(best - 0.01);
      // Exact: the offset from the outline point is along the ellipse normal.
      const q = sceneToLocalOf(el, result.point);
      const normal = { x: (q.x - a) / (a * a), y: (q.y - b) / (b * b) };
      const offset = { x: local.x - q.x, y: local.y - q.y };
      const cross = normal.x * offset.y - normal.y * offset.x;
      expect(
        Math.abs(cross) / (Math.hypot(normal.x, normal.y) * Math.hypot(offset.x, offset.y)),
      ).toBeLessThan(1e-6);
    }
  });

  it("a circle: along the ray from the center", () => {
    const circle = ellipse({ width: 100, height: 100 });
    const result = nearestOutlinePoint(circle, { x: 150 + 30, y: 150 + 40 });
    close(result.point, { x: 150 + 30, y: 150 + 40 });
    expect(result.distance).toBeCloseTo(0, 6);
  });

  it("the center of a circle has a fixed answer", () => {
    const circle = ellipse({ width: 100, height: 100 });
    const result = nearestOutlinePoint(circle, { x: 150, y: 150 });
    expect(result.distance).toBeCloseTo(50, 6);
  });

  it("a very flat ellipse", () => {
    const flat = ellipse({ width: 400, height: 2 });
    const result = nearestOutlinePoint(flat, { x: 300, y: 130 });
    expect(result.distance).toBeCloseTo(28, 3);
  });
});

describe("nearestOutlinePoint: diamond", () => {
  const make = (angle: number) => diamond({ angle });

  it("the nearest point on a side", () => {
    // Side from (100, 0) to (200, 50): its normal through (150, 25).
    const n = { x: 50 / Math.hypot(100, 50), y: -100 / Math.hypot(100, 50) };
    expectNearest(make, { x: 150 + 10 * n.x, y: 25 + 10 * n.y }, { x: 150, y: 25 }, 10);
  });

  it("outside a tip: the tip", () => {
    expectNearest(make, { x: 230, y: 50 }, { x: 200, y: 50 }, 30);
  });

  it("inside: the nearest side", () => {
    const n = { x: 50 / Math.hypot(100, 50), y: -100 / Math.hypot(100, 50) };
    expectNearest(make, { x: 150 - 5 * n.x, y: 25 - 5 * n.y }, { x: 150, y: 25 }, 5);
  });
});

describe("getAnchorPoint and bindingFromPoint", () => {
  it("anchor (0..1 in the box) to a scene point, with rotation", () => {
    for (const degrees of ANGLES) {
      const el = rect({ angle: degrees * DEG });
      close(getAnchorPoint(el, [1, 0.5]), localToScene(el, { x: 200, y: 50 }));
      close(getAnchorPoint(el, [0.25, 0]), localToScene(el, { x: 50, y: 0 }));
    }
  });

  it("bindingFromPoint stores the nearest outline point, normalized", () => {
    for (const degrees of ANGLES) {
      const el = rect({ angle: degrees * DEG });
      const binding = bindingFromPoint(el, localToScene(el, { x: 210, y: 25 }));
      expect(binding.elementId).toBe("r");
      expect(binding.anchor[0]).toBeCloseTo(1, 9);
      expect(binding.anchor[1]).toBeCloseTo(0.25, 9);
      close(getAnchorPoint(el, binding.anchor), localToScene(el, { x: 200, y: 25 }));
    }
  });

  it("an anchor stays on the outline when the shape is resized", () => {
    for (const make of [ellipse, diamond, rect]) {
      const el = make({});
      const binding = bindingFromPoint(el, { x: 290, y: 60 });
      const resized = { ...el, width: 330, height: 70, angle: 30 * DEG } as BindableElement;
      const p = getAnchorPoint(resized, binding.anchor);
      expect(nearestOutlinePoint(resized, p).distance).toBeCloseTo(0, 6);
    }
  });

  it("a zero-size side gives anchor 0.5 on that axis", () => {
    const flat = rect({ height: 0 });
    expect(bindingFromPoint(flat, { x: 150, y: 120 }).anchor).toEqual([0.25, 0.5]);
  });

  it("anchors are clamped to 0..1", () => {
    const b = bindingFromPoint(rect(), { x: 50, y: 50 });
    expect(b.anchor.every((v) => v >= 0 && v <= 1)).toBe(true);
  });
});

describe("anchors on Sharp, Rounded and Pill corners after a move or resize (LLD 8.6)", () => {
  const PILL = 10_000_000;
  /** Largest distance from the outline of every anchor taken around `shape` (every 0.5 deg). */
  function maxDrift(shape: BindableElement, changed: BindableElement): number {
    const cx = shape.x + shape.width / 2;
    const cy = shape.y + shape.height / 2;
    let worst = 0;
    for (let deg = 0; deg < 360; deg += 0.5) {
      const far = { x: cx + 1e4 * Math.cos(deg * DEG), y: cy + 1e4 * Math.sin(deg * DEG) };
      const { anchor } = bindingFromPoint(shape, nearestOutlinePoint(shape, far).point);
      const p = getAnchorPoint(changed, anchor);
      worst = Math.max(worst, nearestOutlinePoint(changed, p).distance);
    }
    return worst;
  }
  const sized = (shape: BindableElement, width: number, height: number) =>
    ({ ...shape, width, height }) as BindableElement;

  it("Sharp: stays on the outline after uniform and non-uniform resizes (rotated too)", () => {
    for (const degrees of ANGLES) {
      const sharp = rect({ angle: degrees * DEG });
      for (const [w, h] of [
        [400, 200],
        [100, 50],
        [400, 100],
        [200, 300],
        [37, 410],
      ] as const) {
        expect(maxDrift(sharp, sized(sharp, w, h))).toBeLessThan(0.5);
      }
    }
  });

  it("every corner choice stays on the outline after a move", () => {
    for (const roundness of [null, 12, PILL]) {
      const shape = rect({ roundness, angle: 30 * DEG });
      expect(maxDrift(shape, { ...shape, x: 433, y: -77 })).toBeLessThan(0.5);
    }
  });

  it("Pill: uniform resizes keep anchors on the outline (a stadium scales with its box)", () => {
    const pill = rect({ roundness: PILL });
    expect(maxDrift(pill, sized(pill, 400, 200))).toBeLessThan(0.5);
    expect(maxDrift(pill, sized(pill, 100, 50))).toBeLessThan(0.5);
  });

  // Known limit (LLD 8.6): the corner radius does not scale like the box, so the measured
  // drift is pinned here (in px for a 200 x 100 shape) to catch a regression, not asserted 0.
  it("Pill: non-uniform resizes drift (measured: 9.2 px at 400 x 100, 14.0 px at 200 x 300)", () => {
    const pill = rect({ roundness: PILL });
    expect(maxDrift(pill, sized(pill, 400, 100))).toBeCloseTo(9.18, 1);
    expect(maxDrift(pill, sized(pill, 200, 300))).toBeCloseTo(14.03, 1);
  });

  it("Rounded (12): resizes drift a few px (measured: 2.2 to 5.0 px)", () => {
    const rounded = rect({ roundness: 12 });
    expect(maxDrift(rounded, sized(rounded, 400, 100))).toBeCloseTo(2.2, 1);
    expect(maxDrift(rounded, sized(rounded, 400, 200))).toBeCloseTo(4.97, 1);
    expect(maxDrift(rounded, sized(rounded, 100, 50))).toBeCloseTo(2.49, 1);
  });
});

describe("findBindingTarget", () => {
  const box = rect({ id: "box", zIndex: 1 });

  it("binds within 10 screen px of the outline, converted with the scale", () => {
    expect(BINDING_DISTANCE_PX).toBe(10);
    expect(findBindingTarget([box], { x: 200, y: 91 }, 1)?.binding.elementId).toBe("box");
    expect(findBindingTarget([box], { x: 200, y: 89 }, 1)).toBeNull();
    // At 200% zoom 10 screen px is 5 scene units.
    expect(findBindingTarget([box], { x: 200, y: 96 }, 2)?.binding.elementId).toBe("box");
    expect(findBindingTarget([box], { x: 200, y: 94 }, 2)).toBeNull();
  });

  it("returns the snapped outline point", () => {
    close(findBindingTarget([box], { x: 200, y: 93 }, 1)!.point, { x: 200, y: 100 });
  });

  it("inside a large shape far from its outline: no binding", () => {
    expect(findBindingTarget([box], { x: 200, y: 150 }, 1)).toBeNull();
  });

  it("skips locked, deleted and non-bindable elements", () => {
    const text = createElement({ type: "text", x: 100, y: 100, width: 200, height: 100 });
    expect(findBindingTarget([rect({ locked: true })], { x: 200, y: 95 }, 1)).toBeNull();
    expect(findBindingTarget([rect({ isDeleted: true })], { x: 200, y: 95 }, 1)).toBeNull();
    expect(findBindingTarget([text], { x: 200, y: 95 }, 1)).toBeNull();
  });

  it("the nearest outline wins", () => {
    const other = rect({ id: "other", y: 92, zIndex: 0 });
    // Pointer at y 95: box outline (y 100) 5 away, other (y 92) 3 away.
    expect(findBindingTarget([other, box], { x: 200, y: 95 }, 1)?.binding.elementId).toBe("other");
  });

  it("on a tie the top-most wins (elements are bottom to top)", () => {
    const twin = rect({ id: "twin", zIndex: 2 });
    expect(findBindingTarget([box, twin], { x: 200, y: 95 }, 1)?.binding.elementId).toBe("twin");
    expect(findBindingTarget([twin, box], { x: 200, y: 95 }, 1)?.binding.elementId).toBe("box");
  });
});

describe("endpointBinding (never both ends on the same shape at the same point)", () => {
  const box = rect({ id: "box" });

  it("binds when the other end is free or on another shape", () => {
    expect(endpointBinding([box], { x: 200, y: 95 }, 1, null)?.binding.elementId).toBe("box");
    const other = {
      binding: { elementId: "x", anchor: [0.5, 0] as [number, number] },
      point: { x: 200, y: 100 },
    };
    expect(endpointBinding([box], { x: 200, y: 95 }, 1, other)?.binding.elementId).toBe("box");
  });

  it("refuses the same shape at the same point", () => {
    const other = {
      binding: { elementId: "box", anchor: [0.5, 0] as [number, number] },
      point: { x: 200, y: 100 },
    };
    expect(endpointBinding([box], { x: 201, y: 95 }, 1, other)).toBeNull();
  });

  it("allows the same shape at a different point", () => {
    const other = {
      binding: { elementId: "box", anchor: [0, 0.5] as [number, number] },
      point: { x: 100, y: 150 },
    };
    expect(endpointBinding([box], { x: 200, y: 95 }, 1, other)?.binding.elementId).toBe("box");
  });
});

function sceneMap(...elements: CanvasElement[]): Map<string, CanvasElement> {
  return new Map(elements.map((el) => [el.id, el]));
}

describe("recomputeBoundArrows", () => {
  const box = rect({ id: "box", x: 0, y: 0, width: 100, height: 100 });
  const far = rect({ id: "far", x: 400, y: 0, width: 100, height: 100 });
  const bound = arrow(
    { x: 100, y: 50 },
    { x: 400, y: 50 },
    {
      startBinding: { elementId: "box", anchor: [1, 0.5] },
      endBinding: { elementId: "far", anchor: [0, 0.5] },
    },
  );

  it("moves the bound end of an arrow whose shape moved; the other end stays", () => {
    const moved = { ...box, y: 40 };
    const [result] = recomputeBoundArrows(sceneMap(moved, far, bound), ["box"]);
    expect(result?.id).toBe("a");
    const ends = linearPointsInScene(result as ElementOfType<"arrow">);
    close(ends[0]!, { x: 100, y: 90 });
    close(ends[1]!, { x: 400, y: 50 });
    expect(result).toMatchObject({ x: 100, y: 50, width: 300, height: 40, angle: 0 });
    expect(result?.version).toBe(bound.version);
  });

  it("follows rotation and resize of the shape", () => {
    const turned = { ...box, angle: 90 * DEG, width: 200, x: -50 };
    const [result] = recomputeBoundArrows(sceneMap(turned, far, bound), ["box"]);
    close(
      linearPointsInScene(result as ElementOfType<"arrow">)[0]!,
      getAnchorPoint(turned, [1, 0.5]),
    );
  });

  it("a rotated arrow gets its rotation folded into the points", () => {
    const rotated = { ...bound, angle: 10 * DEG };
    const moved = { ...box, x: 10 };
    const before = linearPointsInScene(rotated);
    const [result] = recomputeBoundArrows(sceneMap(moved, far, rotated), ["box"]);
    const after = linearPointsInScene(result as ElementOfType<"arrow">);
    expect(result?.angle).toBe(0);
    close(after[1]!, before[1]!);
  });

  it("only returns arrows that actually change", () => {
    expect(recomputeBoundArrows(sceneMap(box, far, bound), ["box"])).toEqual([]);
    const styled = { ...box, strokeColor: "#e03131" };
    expect(recomputeBoundArrows(sceneMap(styled, far, bound), ["box"])).toEqual([]);
  });

  it("a deleted shape clears the binding; the arrow stays where it is", () => {
    const [result] = recomputeBoundArrows(sceneMap({ ...box, isDeleted: true }, far, bound), [
      "box",
    ]);
    expect(result).toMatchObject({
      startBinding: null,
      endBinding: bound.endBinding,
      isDeleted: false,
    });
    expect(result?.points).toEqual(bound.points);
  });

  it("a shape that is not in the scene (not arrived yet) leaves the binding alone", () => {
    expect(recomputeBoundArrows(sceneMap(far, bound), ["box"])).toEqual([]);
  });

  it("a shape locked after binding keeps the arrow bound and followed", () => {
    const [result] = recomputeBoundArrows(sceneMap({ ...box, locked: true, y: 20 }, far, bound), [
      "box",
    ]);
    expect(result?.startBinding?.elementId).toBe("box");
  });

  it("locked arrows still follow their shapes", () => {
    const locked = { ...bound, locked: true };
    expect(recomputeBoundArrows(sceneMap({ ...box, y: 20 }, far, locked), ["box"])).toHaveLength(1);
  });

  it("an arrow in the changed set is re-snapped to its shapes", () => {
    const off = { ...bound, x: bound.x + 5 };
    const [result] = recomputeBoundArrows(sceneMap(box, far, off), ["a"]);
    const ends = linearPointsInScene(result as ElementOfType<"arrow">);
    close(ends[0]!, { x: 100, y: 50 });
    close(ends[1]!, { x: 400, y: 50 });
  });

  it("ignores deleted arrows, lines and unrelated arrows", () => {
    const deleted = { ...bound, isDeleted: true };
    const line = { ...bound, id: "l", type: "line" } as unknown as CanvasElement;
    expect(recomputeBoundArrows(sceneMap({ ...box, y: 9 }, far, deleted, line), ["box"])).toEqual(
      [],
    );
    expect(recomputeBoundArrows(sceneMap({ ...box, y: 9 }, far, bound), ["far"])).toEqual([]);
  });

  it("handles several arrows on the same shape in one pass", () => {
    const second = { ...bound, id: "b", endBinding: null };
    const result = recomputeBoundArrows(
      sceneMap({ ...box, y: 10 }, far, bound, second),
      new Set(["box"]),
    );
    expect(result.map((el) => el.id).sort()).toEqual(["a", "b"]);
  });
});

describe("unbindMovedArrows", () => {
  const bound = arrow(
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    {
      startBinding: { elementId: "s", anchor: [1, 0.5] },
      endBinding: { elementId: "t", anchor: [0, 0.5] },
    },
  );

  it("an arrow moved by itself loses both bindings", () => {
    expect(unbindMovedArrows([bound], new Set(["a"]))[0]).toMatchObject({
      startBinding: null,
      endBinding: null,
    });
  });

  it("keeps bindings to shapes that move with it", () => {
    const [result] = unbindMovedArrows([bound], new Set(["a", "s"]));
    expect(result).toMatchObject({ startBinding: bound.startBinding, endBinding: null });
    expect(unbindMovedArrows([bound], new Set(["a", "s", "t"]))[0]).toBe(bound);
  });

  it("leaves other elements untouched", () => {
    const box = rect();
    expect(unbindMovedArrows([box], new Set(["r"]))[0]).toBe(box);
  });
});

describe("arrowsBoundTo", () => {
  it("ids of live arrows bound to these ids, excluding arrows in the set", () => {
    const s = rect({ id: "s" });
    const a1 = arrow(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { id: "a1", startBinding: { elementId: "s", anchor: [0, 0] } },
    );
    const a2 = arrow(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { id: "a2", endBinding: { elementId: "s", anchor: [0, 0] } },
    );
    const gone = { ...a1, id: "gone", isDeleted: true };
    const other = arrow(
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { id: "o", endBinding: { elementId: "x", anchor: [0, 0] } },
    );
    const all = [s, a1, a2, gone, other];
    expect(arrowsBoundTo(all, new Set(["s"]))).toEqual(["a1", "a2"]);
    expect(arrowsBoundTo(all, new Set(["s", "a1"]))).toEqual(["a2"]);
  });
});
