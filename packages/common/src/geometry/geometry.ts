import type { ElementType } from "../elements/element.js";
import type { Point } from "./viewport.js";

// Geometry shared by the Konva renderer and the SVG serializer (LLD 8.4 and 9), so both
// draw the same shapes. Unless noted, points are LOCAL to the element's box: the origin is
// the element's (x, y), the top-left of the unrotated box. Stored width and height are
// never negative (tools normalize the box).

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type LocalPoint = readonly [number, number];

/** Center of the box in scene coordinates; rotation happens around this point. */
export function getElementCenter(element: Box): Point {
  return { x: element.x + element.width / 2, y: element.y + element.height / 2 };
}

/** Edge midpoints of the box in order top, right, bottom, left (local). */
export function getDiamondPoints(element: Box): [Point, Point, Point, Point] {
  const { width: w, height: h } = element;
  return [
    { x: w / 2, y: 0 },
    { x: w, y: h / 2 },
    { x: w / 2, y: h },
    { x: 0, y: h / 2 },
  ];
}

/** Inner padding for text inside a rectangle. */
export const CONTAINER_TEXT_PADDING = 8;

/**
 * The area that text inside a shape may use (local). Rectangle: the box minus padding.
 * Ellipse and diamond: their inscribed rectangle. Other types: the whole box.
 */
export function getContainerTextBox(element: Box & { type: ElementType }): Rect {
  const { width: w, height: h } = element;
  let innerW = w;
  let innerH = h;
  if (element.type === "rectangle") {
    innerW = w - 2 * CONTAINER_TEXT_PADDING;
    innerH = h - 2 * CONTAINER_TEXT_PADDING;
  } else if (element.type === "ellipse") {
    innerW = w * Math.SQRT1_2;
    innerH = h * Math.SQRT1_2;
  } else if (element.type === "diamond") {
    innerW = w / 2;
    innerH = h / 2;
  }
  innerW = Math.max(0, innerW);
  innerH = Math.max(0, innerH);
  return { x: (w - innerW) / 2, y: (h - innerH) / 2, width: innerW, height: innerH };
}

/** The point halfway along the polyline's length (used for arrow labels), or null if empty. */
export function getPolylineMidpoint(points: readonly LocalPoint[]): Point | null {
  const first = points[0];
  if (!first) return null;

  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1] as LocalPoint;
    const [bx, by] = points[i] as LocalPoint;
    const length = Math.hypot(bx - ax, by - ay);
    lengths.push(length);
    total += length;
  }
  if (total === 0) return { x: first[0], y: first[1] };

  let remaining = total / 2;
  for (let i = 1; i < points.length; i++) {
    const length = lengths[i - 1] as number;
    const [ax, ay] = points[i - 1] as LocalPoint;
    const [bx, by] = points[i] as LocalPoint;
    if (remaining <= length && length > 0) {
      const t = remaining / length;
      return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t };
    }
    remaining -= length;
  }
  const last = points[points.length - 1] as LocalPoint;
  return { x: last[0], y: last[1] };
}

/** Half the opening angle of an arrowhead (30 degrees each side). */
export const ARROWHEAD_ANGLE = Math.PI / 6;

/**
 * Arrowhead length for a stroke width (20 px at the default widths, so heads read clearly).
 * The canvas, PNG, SVG and renderBounds all use it, so they stay in step.
 */
export function arrowheadSize(strokeWidth: number): number {
  return Math.max(20, 6 * strokeWidth);
}

export interface Arrowhead {
  /** [wing, tip, wing] (local). */
  points: [Point, Point, Point];
  /** "triangle" heads are closed and filled; "arrow" heads are an open chevron. */
  closed: boolean;
}

/**
 * Arrowhead at the start or end of a polyline. Its direction follows the segment leading
 * into the tip, skipping zero-length segments. Null if the line has no direction.
 */
export function getArrowheadPoints(
  points: readonly LocalPoint[],
  end: "start" | "end",
  kind: "arrow" | "triangle",
  strokeWidth: number,
): Arrowhead | null {
  const ordered = end === "end" ? points : [...points].reverse();
  const tip = ordered[ordered.length - 1];
  if (!tip) return null;

  let from: LocalPoint | undefined;
  for (let i = ordered.length - 2; i >= 0; i--) {
    const candidate = ordered[i] as LocalPoint;
    if (candidate[0] !== tip[0] || candidate[1] !== tip[1]) {
      from = candidate;
      break;
    }
  }
  if (!from) return null;

  const angle = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const size = arrowheadSize(strokeWidth);
  const wing = (offset: number): Point => ({
    x: tip[0] - size * Math.cos(angle + offset),
    y: tip[1] - size * Math.sin(angle + offset),
  });
  return {
    points: [wing(ARROWHEAD_ANGLE), { x: tip[0], y: tip[1] }, wing(-ARROWHEAD_ANGLE)],
    closed: kind === "triangle",
  };
}
