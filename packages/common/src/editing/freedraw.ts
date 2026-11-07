import type { Box } from "./draw.js";
import type { Point } from "../geometry/viewport.js";

// Freedraw strokes (LLD 8.5 item 2). Distances are given in screen px and divided by the
// zoom, so a stroke has the same density at any zoom.

/** Pointer points closer than this (screen px) to the previous one are skipped. */
export const FREEDRAW_MIN_DISTANCE_PX = 1.5;

/** Simplify tolerance on commit (screen px). */
export const FREEDRAW_SIMPLIFY_PX = 1;

/** A stroke stops collecting points after this many raw points. */
export const MAX_FREEDRAW_POINTS = 5000;

/** Whether `next` is at least 1.5 screen px from `previous` at zoom `scale`. */
export function shouldAddFreedrawPoint(previous: Point, next: Point, scale: number): boolean {
  return Math.hypot(next.x - previous.x, next.y - previous.y) >= FREEDRAW_MIN_DISTANCE_PX / scale;
}

/** Distance from p to the segment a-b (to a itself when a and b are the same point). */
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/**
 * Ramer-Douglas-Peucker: drops points within `tolerance` of the simplified path. The first
 * and last points are always kept. Iterative (no deep recursion on long strokes); the input
 * is not mutated.
 */
export function simplifyPoints(points: readonly Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));
  const keep = new Array<boolean>(points.length).fill(false);
  keep[0] = true;
  keep[points.length - 1] = true;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop() as [number, number];
    let farthest = -1;
    let maxDistance = tolerance;
    for (let i = start + 1; i < end; i++) {
      const d = distanceToSegment(points[i] as Point, points[start] as Point, points[end] as Point);
      if (d > maxDistance) {
        maxDistance = d;
        farthest = i;
      }
    }
    if (farthest < 0) continue;
    keep[farthest] = true;
    stack.push([start, farthest], [farthest, end]);
  }
  return points.filter((_, i) => keep[i]).map((p) => ({ ...p }));
}

/** The points' bounding box, with the points relative to its top-left (scene units). */
export function normalizeFreedraw(points: readonly Point[]): Box & { points: [number, number][] } {
  if (points.length === 0) return { x: 0, y: 0, width: 0, height: 0, points: [] };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return {
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    points: points.map((p) => [p.x - minX, p.y - minY]),
  };
}
