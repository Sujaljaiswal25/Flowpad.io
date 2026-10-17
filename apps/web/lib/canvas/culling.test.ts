import { createElement } from "@repo/common";
import type { Bounds, CanvasElement } from "@repo/common";
import { describe, expect, it } from "vitest";
import { fakeMeasure } from "../test/fake-measure";
import { CULL_MARGIN, createCuller, renderBounds, viewBounds } from "./culling";

// The view is the scene box 0..1000 x 0..1000 (no margin) unless a test says otherwise.
const view: Bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };
const bounds = (el: CanvasElement) => renderBounds(el, fakeMeasure);

describe("viewBounds", () => {
  it("is the visible scene box plus a margin of a fraction of the screen", () => {
    const size = { width: 800, height: 600 };
    expect(viewBounds({ x: 0, y: 0, scale: 1 }, size, 0)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 800,
      maxY: 600,
    });
    // Panned by (-100, -50) on screen and zoomed to 200%: scene 50..450 x 25..325.
    expect(viewBounds({ x: -100, y: -50, scale: 2 }, size, 0.5)).toEqual({
      minX: 50 - 200,
      minY: 25 - 150,
      maxX: 450 + 200,
      maxY: 325 + 150,
    });
    expect(CULL_MARGIN).toBe(0.1);
  });
});

describe("renderBounds", () => {
  it("includes half the stroke width", () => {
    const rect = createElement({
      type: "rectangle",
      x: 10,
      y: 10,
      width: 100,
      height: 50,
      strokeWidth: 8,
    });
    expect(bounds(rect)).toEqual({ minX: 6, minY: 6, maxX: 114, maxY: 64 });
  });

  it("includes arrowheads that stick out of the points' box", () => {
    // Horizontal arrow: zero-height box, but the head spreads ±30° around the tip.
    const arrow = createElement({
      type: "arrow",
      x: 0,
      y: 100,
      width: 100,
      height: 0,
      strokeWidth: 2,
      points: [
        [0, 0],
        [100, 0],
      ],
      endArrowhead: "triangle",
    });
    const b = bounds(arrow);
    expect(b.minY).toBeLessThan(100 - 4); // head half-height is 10·sin 30° = 5, plus 1 stroke
    expect(b.maxY).toBeGreaterThan(100 + 4);
  });

  it("includes shape text that overflows above and below the shape", () => {
    const rect = createElement({
      type: "rectangle",
      x: 0,
      y: 100,
      width: 60,
      height: 20,
      strokeWidth: 0,
      text: "a long label that wraps onto many lines",
      fontSize: 20,
    });
    const b = bounds(rect);
    expect(b.minY).toBeLessThan(100 - 20);
    expect(b.maxY).toBeGreaterThan(120 + 20);
  });

  it("includes an arrow label wider than the arrow", () => {
    const arrow = createElement({
      type: "arrow",
      x: 100,
      y: 0,
      width: 0,
      height: 100,
      strokeWidth: 0,
      points: [
        [0, 0],
        [0, 100],
      ],
      text: "wide label",
      fontSize: 20,
    });
    const b = bounds(arrow);
    expect(b.minX).toBeLessThan(100 - 40);
    expect(b.maxX).toBeGreaterThan(100 + 40);
  });

  it("follows rotation", () => {
    const rect = createElement({
      type: "rectangle",
      x: 0,
      y: 0,
      width: 100,
      height: 10,
      strokeWidth: 0,
      angle: Math.PI / 2,
    });
    const b = bounds(rect);
    expect(b.minX).toBeCloseTo(45, 6);
    expect(b.maxY).toBeCloseTo(55, 6);
  });

  it("is cached per element object (same result, recomputed for a new version)", () => {
    const rect = createElement({ type: "rectangle", width: 10, height: 10 });
    expect(bounds(rect)).toBe(bounds(rect));
    expect(bounds({ ...rect, width: 20 }).maxX).toBeGreaterThan(bounds(rect).maxX);
  });
});

describe("createCuller", () => {
  const at = (id: string, x: number, y: number, extra: Partial<CanvasElement> = {}) =>
    createElement({
      type: "rectangle",
      id,
      x,
      y,
      width: 50,
      height: 50,
      strokeWidth: 2,
      ...extra,
    } as Parameters<typeof createElement>[0]);

  it("keeps elements intersecting the view, in order, and drops the others", () => {
    const cull = createCuller(fakeMeasure);
    const ordered = [at("in", 100, 100), at("far", 5000, 5000), at("also", 900, 900)];
    expect(cull(ordered, view, new Set())).toEqual(["in", "also"]);
  });

  it("keeps an element at the viewport edge, including one whose box is just outside but whose stroke reaches in", () => {
    const cull = createCuller(fakeMeasure);
    const touching = at("touching", 1000, 500); // box starts exactly at the edge
    const strokeIn = at("stroke", 1003, 500, { strokeWidth: 8 }); // box 3 px out, stroke 4 px
    const out = at("out", 1003, 500, { strokeWidth: 2 }); // 3 px out, stroke 1 px
    expect(cull([touching, strokeIn, out], view, new Set())).toEqual(["touching", "stroke"]);
  });

  it("keeps an arrow whose head pokes into the view", () => {
    const cull = createCuller(fakeMeasure);
    const arrow = createElement({
      type: "arrow",
      id: "arrow",
      x: 0,
      y: 1004,
      width: 100,
      height: 0,
      strokeWidth: 2,
      points: [
        [0, 0],
        [100, 0],
      ],
      endArrowhead: "triangle",
    });
    expect(cull([arrow], view, new Set())).toEqual(["arrow"]);
  });

  it("always keeps the given ids (selected, moving, edited), wherever they are", () => {
    const cull = createCuller(fakeMeasure);
    expect(cull([at("far", 5000, 5000)], view, new Set(["far"]))).toEqual(["far"]);
  });

  it("returns the same array while the visible ids do not change", () => {
    const cull = createCuller(fakeMeasure);
    const a = at("a", 100, 100);
    const first = cull([a, at("far", 5000, 5000)], view, new Set());
    const panned = { ...view, minX: 10, maxX: 1010 };
    expect(cull([a, at("far", 5000, 5000)], panned, new Set())).toBe(first);
    expect(cull([a, at("b", 200, 200)], panned, new Set())).not.toBe(first);
  });
});
