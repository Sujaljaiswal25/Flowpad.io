import type { Point } from "../geometry/viewport.js";

// Geometry for drawing new elements (LLD 8.5). Inputs and outputs are scene coordinates;
// boxes are always normalized (non-negative width and height).

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Shapes smaller than this on screen count as a click, not a drawing. */
export const MIN_DRAW_SIZE_PX = 3;

/** Angle step for Shift + line or arrow. */
export const ANGLE_SNAP_DEGREES = 15;

/** Box from a drag. With keepSquare, both sides take the larger one, in the drag direction. */
export function boxFromDrag(start: Point, end: Point, keepSquare: boolean): Box {
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (keepSquare) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = dx < 0 ? -side : side;
    dy = dy < 0 ? -side : side;
  }
  return {
    x: Math.min(start.x, start.x + dx),
    y: Math.min(start.y, start.y + dy),
    width: Math.abs(dx),
    height: Math.abs(dy),
  };
}

/** `end` rotated around `start` to the nearest multiple of `stepDegrees`, same length. */
export function snapAngle(start: Point, end: Point, stepDegrees = ANGLE_SNAP_DEGREES): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return end;
  const step = (stepDegrees * Math.PI) / 180;
  const angle = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: start.x + length * Math.cos(angle), y: start.y + length * Math.sin(angle) };
}

/**
 * A two-point line or arrow: x, y is the top-left of the points' bounding box, points are
 * relative to it, and width and height are the bounding box size.
 */
export function linearFromPoints(start: Point, end: Point): Box & { points: [number, number][] } {
  const x = Math.min(start.x, end.x);
  const y = Math.min(start.y, end.y);
  return {
    x,
    y,
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
    points: [
      [start.x - x, start.y - y],
      [end.x - x, end.y - y],
    ],
  };
}

/** True if a drawn element (scene size) is smaller than MIN_DRAW_SIZE_PX on screen. */
export function isTooSmall(width: number, height: number, scale: number): boolean {
  return Math.max(width, height) * scale < MIN_DRAW_SIZE_PX;
}
