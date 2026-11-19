import { describe, expect, it } from "vitest";
import type { Bounds } from "./bounds.js";
import { ELEMENT_LIMITS, canvasElementSchema } from "../elements/element.js";
import type { CanvasElement } from "../elements/element.js";
import { createElement } from "../elements/element-factory.js";
import { fakeMeasure } from "../fake-measure.js";
import { exportPixelSize, getExportBounds, renderBounds } from "./render-bounds.js";

const bounds = (el: CanvasElement) => renderBounds(el, fakeMeasure);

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

  it("a huge roundness (pill) neither grows nor shrinks the bounds", () => {
    const sharp = createElement({
      type: "rectangle",
      x: 10,
      y: 10,
      width: 100,
      height: 50,
      strokeWidth: 8,
    });
    for (const roundness of [12, ELEMENT_LIMITS.maxCoordinate]) {
      const rounded = { ...sharp, roundness };
      expect(canvasElementSchema.safeParse(rounded).success).toBe(true);
      expect(bounds(rounded)).toEqual(bounds(sharp));
      expect(bounds({ ...rounded, angle: 0.7 })).toEqual(bounds({ ...sharp, angle: 0.7 }));
    }
  });

  it("adds no stroke for images (they draw none)", () => {
    const image = createElement({ type: "image", x: 10, y: 20, width: 100, height: 50 });
    expect(renderBounds(image, fakeMeasure)).toEqual({ minX: 10, minY: 20, maxX: 110, maxY: 70 });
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

describe("getExportBounds", () => {
  const rect = (x: number, y: number, extra: Partial<CanvasElement> = {}) =>
    createElement({
      type: "rectangle",
      x,
      y,
      width: 100,
      height: 50,
      strokeWidth: 2,
      ...extra,
    } as never) as CanvasElement;

  it("is null for no elements or only tombstones", () => {
    expect(getExportBounds([], 10, fakeMeasure)).toBeNull();
    expect(getExportBounds([rect(0, 0, { isDeleted: true })], 10, fakeMeasure)).toBeNull();
  });

  it("is the union of the render bounds plus padding, skipping tombstones", () => {
    const b = getExportBounds(
      [rect(0, 0), rect(200, 100), rect(5000, 5000, { isDeleted: true })],
      10,
      fakeMeasure,
    );
    // Stroke 2: each box grows by 1; padding 10 on every side.
    expect(b).toEqual({ minX: -11, minY: -11, maxX: 311, maxY: 161 });
  });

  it("includes arrowheads, overflowing shape text and arrow labels", () => {
    const shape = rect(0, 0, {
      strokeWidth: 0,
      height: 20,
      width: 60,
      text: "a long label that wraps onto many lines",
    });
    const arrow = createElement({
      type: "arrow",
      x: 500,
      y: 0,
      width: 0,
      height: 100,
      strokeWidth: 0,
      points: [
        [0, 0],
        [0, 100],
      ],
      endArrowhead: "triangle",
      text: "wide label",
    });
    const b = getExportBounds([shape, arrow], 0, fakeMeasure) as Bounds;
    expect(b).toEqual({
      minX: Math.min(bounds(shape).minX, bounds(arrow).minX),
      minY: Math.min(bounds(shape).minY, bounds(arrow).minY),
      maxX: Math.max(bounds(shape).maxX, bounds(arrow).maxX),
      maxY: Math.max(bounds(shape).maxY, bounds(arrow).maxY),
    });
    expect(b.minY).toBeLessThan(-20); // overflowing shape text
    expect(b.maxX).toBeGreaterThan(540); // arrow label wider than the arrow
    expect(b.maxY).toBeGreaterThan(100); // arrowhead
  });

  it("follows rotation", () => {
    const b = getExportBounds(
      [rect(0, 0, { strokeWidth: 0, width: 100, height: 10, angle: Math.PI / 2 })],
      0,
      fakeMeasure,
    ) as Bounds;
    expect(b.minX).toBeCloseTo(45, 6);
    expect(b.maxY).toBeCloseTo(55, 6);
  });
});

describe("exportPixelSize", () => {
  it("rounds the bounds up to whole pixels, then multiplies by the scale", () => {
    const b = { minX: -0.5, minY: 10, maxX: 100, maxY: 60.2 };
    expect(exportPixelSize(b, 1)).toEqual({ width: 101, height: 51 });
    expect(exportPixelSize(b, 3)).toEqual({ width: 303, height: 153 });
  });

  it("is at least one pixel per side", () => {
    expect(exportPixelSize({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 2)).toEqual({
      width: 2,
      height: 2,
    });
  });
});
