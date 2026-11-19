import type { CanvasElement } from "../elements/element.js";
import { getDiamondPoints } from "./geometry.js";
import { clampedCornerRadius, insideRoundedRect, nearestOnRoundedRect } from "./rounded-rect.js";
import type { Point } from "./viewport.js";

// Geometry hit-testing for selection and the eraser (LLD 8.5 item 3). `tolerance` is in
// scene units (callers pass a screen tolerance divided by the zoom scale).

/** A scene point in the element's local, unrotated box frame (origin at x, y). */
export function sceneToLocal(element: CanvasElement, point: Point): Point {
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  const cos = Math.cos(-element.angle);
  const sin = Math.sin(-element.angle);
  const dx = point.x - cx;
  const dy = point.y - cy;
  return {
    x: dx * cos - dy * sin + element.width / 2,
    y: dx * sin + dy * cos + element.height / 2,
  };
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lengthSq = abx * abx + aby * aby;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lengthSq));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

function distanceToPolyline(p: Point, points: readonly Point[], closed: boolean): number {
  if (points.length === 1) return Math.hypot(p.x - points[0]!.x, p.y - points[0]!.y);
  let best = Infinity;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    best = Math.min(best, distanceToSegment(p, points[i]!, points[(i + 1) % points.length]!));
  }
  return best;
}

function insidePolygon(p: Point, points: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i]!;
    const b = points[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Inside, and distance to the outline, for the shape in local coordinates. */
function shapeGeometry(element: CanvasElement, p: Point): { inside: boolean; distance: number } {
  const { width: w, height: h } = element;
  if (element.type === "ellipse") {
    const a = w / 2;
    const b = h / 2;
    const dx = p.x - a;
    const dy = p.y - b;
    const length = Math.hypot(dx, dy);
    if (a === 0 || b === 0)
      return { inside: false, distance: distanceToSegment(p, { x: 0, y: 0 }, { x: w, y: h }) };
    if (length === 0) return { inside: true, distance: Math.min(a, b) };
    // Ellipse radius along the ray from the center through p.
    const radius = 1 / Math.hypot(dx / length / a, dy / length / b);
    return { inside: length <= radius, distance: Math.abs(length - radius) };
  }
  if (element.type === "diamond") {
    const points = getDiamondPoints(element);
    return { inside: insidePolygon(p, points), distance: distanceToPolyline(p, points, true) };
  }
  // A rounded rectangle follows its drawn outline (the empty box corners do not count).
  const radius = element.type === "rectangle" ? clampedCornerRadius(element.roundness, w, h) : 0;
  if (radius > 0) {
    const nearest = nearestOnRoundedRect(p, w, h, radius);
    return {
      inside: insideRoundedRect(p, w, h, radius),
      distance: Math.hypot(p.x - nearest.x, p.y - nearest.y),
    };
  }
  // Sharp corners (and text, image boxes): the fast box path.
  const corners = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const inside = p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h;
  return { inside, distance: distanceToPolyline(p, corners, true) };
}

function hasText(element: CanvasElement): boolean {
  return "text" in element && typeof element.text === "string" && element.text.length > 0;
}

/**
 * True if `point` (scene) hits the element. Lines, arrows and freedraw: within
 * tolerance + half the stroke of the path. Rectangle, ellipse and diamond: near the outline,
 * or anywhere inside when filled or holding text (a rounded rectangle by its rounded
 * outline). Text and image: inside the box + tolerance.
 */
export function pointInElement(element: CanvasElement, point: Point, tolerance: number): boolean {
  const p = sceneToLocal(element, point);
  const band = tolerance + element.strokeWidth / 2;

  switch (element.type) {
    case "line":
    case "arrow":
    case "freedraw": {
      const points = (element.points ?? []).map(([x, y]) => ({ x, y }));
      if (points.length === 0) return false;
      return distanceToPolyline(p, points, false) <= band;
    }
    case "text":
    case "image": {
      const { inside, distance } = shapeGeometry(element, p);
      return inside || distance <= tolerance;
    }
    case "rectangle":
    case "ellipse":
    case "diamond": {
      const { inside, distance } = shapeGeometry(element, p);
      if (inside && (element.fillColor !== "transparent" || hasText(element))) return true;
      return distance <= band;
    }
  }
}
