import { boxesIntersect, expandBounds, getElementBounds, pointInElement } from "@repo/common";
import type { Bounds, CanvasElement, Point } from "@repo/common";
import { HIT_TOLERANCE_PX } from "./selection";

// Eraser (LLD 8.5 item 6): the elements the pointer passes over, found with the same
// geometry hit test as selection (pointInElement). Pure; the store and pointer hook use it.

/**
 * Points along from -> to, at most half the hit tolerance apart (scene units at zoom
 * `scale`), so a fast drag cannot jump over a thin element. Both ends are included.
 */
export function eraserSamples(from: Point, to: Point, scale: number): Point[] {
  const maxStep = HIT_TOLERANCE_PX / scale / 2;
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / maxStep);
  if (steps === 0) return [{ ...to }];
  const samples: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    samples.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  return samples;
}

function segmentBounds(from: Point, to: Point): Bounds {
  return {
    minX: Math.min(from.x, to.x),
    minY: Math.min(from.y, to.y),
    maxX: Math.max(from.x, to.x),
    maxY: Math.max(from.y, to.y),
  };
}

/**
 * Ids of live, unlocked elements hit anywhere along from -> to (scene). Transparent shapes
 * are hit by their outline only, like selection. A cheap bounds check runs first.
 */
export function erasableAlong(
  elements: Iterable<CanvasElement>,
  from: Point,
  to: Point,
  scale: number,
): string[] {
  const tolerance = HIT_TOLERANCE_PX / scale;
  const path = segmentBounds(from, to);
  let samples: Point[] | null = null;
  const hits: string[] = [];
  for (const element of elements) {
    if (element.isDeleted || element.locked) continue;
    const margin = tolerance + element.strokeWidth / 2;
    if (!boxesIntersect(expandBounds(getElementBounds(element), margin), path)) continue;
    samples ??= eraserSamples(from, to, scale);
    if (samples.some((point) => pointInElement(element, point, tolerance))) hits.push(element.id);
  }
  return hits;
}
