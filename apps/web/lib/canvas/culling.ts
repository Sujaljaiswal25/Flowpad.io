import { getArrowheadPoints, getElementBounds, localToScene } from "@repo/common";
import type { Bounds, CanvasElement, Point, Viewport } from "@repo/common";
import { ARROW_LABEL_PADDING, arrowLabelLayout, shapeTextLayout } from "./text-edit";
import type { LocalRect } from "./text-edit";
import type { MeasureText } from "./text-measure";

// Viewport culling (LLD 8.8): the scene layer renders only elements whose drawn area meets
// the visible scene box plus a margin. On-screen only: exports render every element.

/**
 * Extra margin on each side, as a fraction of the screen size. Culling is recomputed every
 * animation frame while panning or zooming, so a small margin is enough to avoid pop-in.
 */
export const CULL_MARGIN = 0.1;

/** The visible scene box, grown by `marginRatio` of the screen on every side. */
export function viewBounds(
  viewport: Viewport,
  size: { width: number; height: number },
  marginRatio = CULL_MARGIN,
): Bounds {
  const w = size.width / viewport.scale;
  const h = size.height / viewport.scale;
  const minX = 0 - viewport.x / viewport.scale; // 0 - x avoids -0
  const minY = 0 - viewport.y / viewport.scale;
  return {
    minX: minX - w * marginRatio,
    minY: minY - h * marginRatio,
    maxX: minX + w + w * marginRatio,
    maxY: minY + h + h * marginRatio,
  };
}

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
 * Scene bounds of everything the element draws: its rotated box, half the stroke width,
 * arrowheads, shape text overflowing the shape and arrow labels. Cached per element object
 * (elements are immutable; every change is a new object).
 */
export function renderBounds(element: CanvasElement, measure: MeasureText): Bounds {
  const cached = cache.get(element);
  if (cached) return cached;
  const extra = extraLocalPoints(element, measure).map((p) => localToScene(element, p));
  const b = grow(getElementBounds(element), extra);
  const half = element.strokeWidth / 2;
  const result = {
    minX: b.minX - half,
    minY: b.minY - half,
    maxX: b.maxX + half,
    maxY: b.maxY + half,
  };
  cache.set(element, result);
  return result;
}

const intersects = (a: Bounds, b: Bounds) =>
  a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * A culling function that keeps its last result: ids of `ordered` (bottom to top) that meet
 * `view`, plus every id in `always` (selected, moving or edited elements need their nodes).
 * Returns the previous array when the ids did not change, so React can skip the render.
 */
export function createCuller(measure: MeasureText) {
  let last: string[] = [];
  return (
    ordered: readonly CanvasElement[],
    view: Bounds,
    always: ReadonlySet<string>,
  ): string[] => {
    const ids: string[] = [];
    for (const element of ordered) {
      if (always.has(element.id) || intersects(renderBounds(element, measure), view)) {
        ids.push(element.id);
      }
    }
    if (sameIds(ids, last)) return last;
    last = ids;
    return ids;
  };
}
