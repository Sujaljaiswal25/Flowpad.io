import { getElementBounds, localToScene } from "./bounds.js";
import type { Bounds } from "./bounds.js";
import type { CanvasElement } from "../elements/element.js";
import { getArrowheadPoints } from "./geometry.js";
import { ARROW_LABEL_PADDING, arrowLabelLayout, shapeTextLayout } from "../elements/text-layout.js";
import type { LocalRect, MeasureText } from "../elements/text-layout.js";
import type { Point } from "./viewport.js";

// Bounds of everything an element DRAWS (LLD 8.8): used by viewport culling and by PNG and
// SVG export, so both agree on what is drawn.

function grow(bounds: Bounds, points: readonly Point[]): Bounds {
  let { minX, minY, maxX, maxY } = bounds;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

const corners = (r: LocalRect, pad = 0): Point[] => [
  { x: r.x - pad, y: r.y - pad },
  { x: r.x + r.width + pad, y: r.y - pad },
  { x: r.x + r.width + pad, y: r.y + r.height + pad },
  { x: r.x - pad, y: r.y + r.height + pad },
];

/** Local points drawn outside the element box: arrowheads, overflowing text, arrow labels. */
function extraLocalPoints(element: CanvasElement, measure: MeasureText): Point[] {
  const extra: Point[] = [];
  if (element.type === "arrow") {
    const points = element.points ?? [];
    for (const [end, kind] of [
      ["start", element.startArrowhead],
      ["end", element.endArrowhead],
    ] as const) {
      const head = kind ? getArrowheadPoints(points, end, kind, element.strokeWidth) : null;
      if (head) extra.push(...head.points);
    }
    if (element.text) {
      extra.push(...corners(arrowLabelLayout(element, element.text, measure), ARROW_LABEL_PADDING));
    }
  }
  if (
    (element.type === "rectangle" || element.type === "ellipse" || element.type === "diamond") &&
    element.text
  ) {
    extra.push(...corners(shapeTextLayout(element, element.text, measure)));
  }
  return extra;
}

const cache = new WeakMap<CanvasElement, Bounds>();

/**
 * Scene bounds of everything the element draws: its rotated box, half the stroke width
 * (none for images),
 * arrowheads, shape text overflowing the shape and arrow labels. Cached per element object
 * (elements are immutable; every change is a new object).
 */
export function renderBounds(element: CanvasElement, measure: MeasureText): Bounds {
  const cached = cache.get(element);
  if (cached) return cached;
  const extra = extraLocalPoints(element, measure).map((p) => localToScene(element, p));
  const b = grow(getElementBounds(element), extra);
  // Images draw no stroke (strokeWidth is not a style that applies to them).
  const half = element.type === "image" ? 0 : element.strokeWidth / 2;
  const result = {
    minX: b.minX - half,
    minY: b.minY - half,
    maxX: b.maxX + half,
    maxY: b.maxY + half,
  };
  cache.set(element, result);
  return result;
}

/**
 * The area an export covers: the union of the live elements' render bounds plus `padding`
 * on every side, or null when there is nothing to export.
 */
export function getExportBounds(
  elements: Iterable<CanvasElement>,
  padding: number,
  measure: MeasureText,
): Bounds | null {
  let result: Bounds | null = null;
  for (const element of elements) {
    if (element.isDeleted) continue;
    const b = renderBounds(element, measure);
    result = result
      ? {
          minX: Math.min(result.minX, b.minX),
          minY: Math.min(result.minY, b.minY),
          maxX: Math.max(result.maxX, b.maxX),
          maxY: Math.max(result.maxY, b.maxY),
        }
      : b;
  }
  if (!result) return null;
  return {
    minX: result.minX - padding,
    minY: result.minY - padding,
    maxX: result.maxX + padding,
    maxY: result.maxY + padding,
  };
}

/**
 * Output size in pixels for export bounds (padding included) at `scale`: the scene size
 * rounded up to whole pixels (at least 1), times the scale. PNG and SVG both use this.
 */
export function exportPixelSize(bounds: Bounds, scale: number): { width: number; height: number } {
  const width = Math.max(1, Math.ceil(bounds.maxX - bounds.minX));
  const height = Math.max(1, Math.ceil(bounds.maxY - bounds.minY));
  return { width: width * scale, height: height * scale };
}
