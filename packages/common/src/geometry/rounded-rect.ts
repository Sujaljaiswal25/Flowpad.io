import type { Point } from "./viewport.js";

// Rounded rectangle geometry in the local, unrotated box frame (origin at the top-left).
// Shared by hit-testing (LLD 8.5 item 3) and arrow binding (LLD 8.6), so both follow the
// outline Konva and the SVG export draw.

/** The drawn corner radius: Konva clamps `roundness` to 0..half the shorter side; so do we. */
export function clampedCornerRadius(roundness: number | null, w: number, h: number): number {
  return Math.max(0, Math.min(roundness ?? 0, w / 2, h / 2));
}

/** The point of the inner rectangle [r, w - r] x [r, h - r] nearest to p. */
function nearestInner(p: Point, w: number, h: number, r: number): Point {
  return {
    x: Math.max(r, Math.min(w - r, p.x)),
    y: Math.max(r, Math.min(h - r, p.y)),
  };
}

/**
 * Rectangle with corner radius r (r = 0: sharp corners). A rounded rectangle is the inner
 * rectangle [r, w - r] x [r, h - r] grown by r, so outside the inner rectangle the nearest
 * outline point is r away from the nearest inner point; inside it, a straight side.
 */
export function nearestOnRoundedRect(p: Point, w: number, h: number, r: number): Point {
  const q = nearestInner(p, w, h, r);
  const dx = p.x - q.x;
  const dy = p.y - q.y;
  const length = Math.hypot(dx, dy);
  if (length > 0) return { x: q.x + (dx / length) * r, y: q.y + (dy / length) * r };
  // Inside the inner rectangle: the nearest straight side.
  const sides = [
    { d: p.x, point: { x: 0, y: p.y } },
    { d: w - p.x, point: { x: w, y: p.y } },
    { d: p.y, point: { x: p.x, y: 0 } },
    { d: h - p.y, point: { x: p.x, y: h } },
  ];
  return sides.reduce((best, side) => (side.d < best.d ? side : best)).point;
}

/** Whether p is inside the rounded rectangle (on the outline counts). */
export function insideRoundedRect(p: Point, w: number, h: number, r: number): boolean {
  const q = nearestInner(p, w, h, r);
  return Math.hypot(p.x - q.x, p.y - q.y) <= r;
}
