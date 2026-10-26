import { createElement, getSelectionBounds, recomputeBoundArrows } from "@repo/common";
import type { Bounds, Viewport } from "@repo/common";
import { describe, expect, it } from "vitest";
import { generatedDiagram } from "@/shared/test/generated-diagram";
import { viewBounds } from "./culling";
import { INSERT_MARGIN_PX, insertViewport, placeDiagram } from "./insert-diagram";

const SIZE = { width: 1200, height: 800 };
const center = (b: Bounds) => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });
const box = (minX: number, minY: number, maxX: number, maxY: number): Bounds => ({
  minX,
  minY,
  maxX,
  maxY,
});

const VIEWPORTS: [string, Viewport][] = [
  ["the origin at zoom 1", { x: 0, y: 0, scale: 1 }],
  ["a non-zero pan", { x: -3456.5, y: 789.25, scale: 1 }],
  ["zoom 0.5", { x: 321, y: -654, scale: 0.5 }],
  ["zoom 2.5", { x: -1000, y: 2000, scale: 2.5 }],
];

describe("placeDiagram", () => {
  it.each(VIEWPORTS)("centers the diagram on the view at %s", (_, viewport) => {
    const placed = placeDiagram(generatedDiagram(), viewport, SIZE, []);
    const got = center(getSelectionBounds(placed)!);
    const want = center(viewBounds(viewport, SIZE, 0));
    expect(got.x).toBeCloseTo(want.x, 6);
    expect(got.y).toBeCloseTo(want.y, 6);
  });

  it("gives new ids at version 1 and stacks above the existing scene", () => {
    const source = generatedDiagram(5);
    const existing = [createElement({ type: "rectangle", id: "old", zIndex: 41 })];
    const placed = placeDiagram(source, VIEWPORTS[1]![1], SIZE, existing);
    expect(placed).toHaveLength(source.length);
    const sourceIds = new Set(source.map((el) => el.id));
    for (const el of placed) {
      expect(sourceIds.has(el.id)).toBe(false);
      expect(el.version).toBe(1);
      expect(el.zIndex).toBeGreaterThan(41);
    }
  });

  it("keeps every arrow bound to the new ids of its shapes", () => {
    const placed = placeDiagram(generatedDiagram(), VIEWPORTS[2]![1], SIZE, []);
    const ids = new Set(placed.map((el) => el.id));
    const arrows = placed.filter((el) => el.type === "arrow");
    expect(arrows.length).toBeGreaterThan(40);
    for (const arrow of arrows) {
      expect(ids.has(arrow.startBinding!.elementId)).toBe(true);
      expect(ids.has(arrow.endBinding!.elementId)).toBe(true);
    }
  });

  it.each(VIEWPORTS)("leaves bound arrows unchanged for the recompute at %s", (_, viewport) => {
    const placed = placeDiagram(generatedDiagram(), viewport, SIZE, []);
    const scene = new Map(placed.map((el) => [el.id, el]));
    expect(recomputeBoundArrows(scene, scene.keys())).toEqual([]);
  });

  it("returns nothing for nothing", () => {
    expect(placeDiagram([], VIEWPORTS[0]![1], SIZE, [])).toEqual([]);
  });
});

describe("insertViewport", () => {
  /** The diagram's bounds on screen with the new viewport. */
  const onScreen = (b: Bounds, v: Viewport) =>
    box(
      b.minX * v.scale + v.x,
      b.minY * v.scale + v.y,
      b.maxX * v.scale + v.x,
      b.maxY * v.scale + v.y,
    );

  it("keeps the zoom when the diagram fits and centers it", () => {
    const viewport = { x: 100, y: 50, scale: 1.5 };
    const b = box(-200, -100, 200, 100); // 600 x 300 on screen.
    const next = insertViewport(b, viewport, SIZE);
    expect(next.scale).toBe(1.5);
    const s = onScreen(b, next);
    expect(center(s).x).toBeCloseTo(SIZE.width / 2, 6);
    expect(center(s).y).toBeCloseTo(SIZE.height / 2, 6);
  });

  it("zooms out to fit a diagram larger than the screen, fully visible", () => {
    const viewport = { x: 0, y: 0, scale: 1 };
    const b = box(0, 0, 3000, 1000);
    const next = insertViewport(b, viewport, SIZE);
    expect(next.scale).toBeCloseTo((SIZE.width - 2 * INSERT_MARGIN_PX) / 3000, 6);
    const s = onScreen(b, next);
    expect(s.minX).toBeGreaterThanOrEqual(0);
    expect(s.minY).toBeGreaterThanOrEqual(0);
    expect(s.maxX).toBeLessThanOrEqual(SIZE.width);
    expect(s.maxY).toBeLessThanOrEqual(SIZE.height);
    expect(center(s).x).toBeCloseTo(SIZE.width / 2, 6);
    expect(center(s).y).toBeCloseTo(SIZE.height / 2, 6);
  });

  it("never zooms in past 1 when fitting from a high zoom", () => {
    const viewport = { x: 0, y: 0, scale: 4 };
    const b = box(0, 0, 500, 300); // 2000 x 1200 on screen at zoom 4.
    expect(insertViewport(b, viewport, SIZE).scale).toBe(1);
  });

  it("never zooms out below 0.1", () => {
    const b = box(0, 0, 200_000, 100);
    const next = insertViewport(b, { x: 0, y: 0, scale: 1 }, SIZE);
    expect(next.scale).toBe(0.1);
    expect(center(onScreen(b, next)).x).toBeCloseTo(SIZE.width / 2, 6);
  });
});
