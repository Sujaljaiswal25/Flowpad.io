import type { CanvasElement } from "../elements/element.js";
import { getDiamondPoints } from "./geometry.js";
import type { Point } from "./viewport.js";

// Axis-aligned bounds in scene coordinates (LLD 8.5 item 3, 8.8 culling, 9 SVG viewBox).

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Rotates a point that is local to the element's box into scene coordinates. */
export function localToScene(element: CanvasElement, local: Point): Point {
  const cx = element.width / 2;
  const cy = element.height / 2;
  const cos = Math.cos(element.angle);
  const sin = Math.sin(element.angle);
  const dx = local.x - cx;
  const dy = local.y - cy;
  return {
    x: element.x + cx + dx * cos - dy * sin,
    y: element.y + cy + dx * sin + dy * cos,
  };
}

function boundsOf(points: readonly Point[]): Bounds {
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
  return { minX, minY, maxX, maxY };
}

/** Tight axis-aligned bounds of the rotated element. */
export function getElementBounds(element: CanvasElement): Bounds {
  const { width: w, height: h } = element;

  if (element.type === "ellipse") {
    const a = w / 2;
    const b = h / 2;
    const cos = Math.cos(element.angle);
    const sin = Math.sin(element.angle);
    const halfX = Math.sqrt((a * cos) ** 2 + (b * sin) ** 2);
    const halfY = Math.sqrt((a * sin) ** 2 + (b * cos) ** 2);
    const cx = element.x + a;
    const cy = element.y + b;
    return { minX: cx - halfX, minY: cy - halfY, maxX: cx + halfX, maxY: cy + halfY };
  }

  let local: Point[];
  if (element.type === "diamond") {
    local = getDiamondPoints(element);
  } else if (
    (element.type === "line" || element.type === "arrow" || element.type === "freedraw") &&
    element.points &&
    element.points.length > 0
  ) {
    local = element.points.map(([x, y]) => ({ x, y }));
  } else {
    local = [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
  }
  return boundsOf(local.map((p) => localToScene(element, p)));
}

/** True if the boxes overlap or touch. */
export function boxesIntersect(a: Bounds, b: Bounds): boolean {
  return a.minX <= b.maxX && a.maxX >= b.minX && a.minY <= b.maxY && a.maxY >= b.minY;
}

export function expandBounds(bounds: Bounds, margin: number): Bounds {
  return {
    minX: bounds.minX - margin,
    minY: bounds.minY - margin,
    maxX: bounds.maxX + margin,
    maxY: bounds.maxY + margin,
  };
}

/** Union of the elements' bounds, or null when there are none. */
export function getSelectionBounds(elements: Iterable<CanvasElement>): Bounds | null {
  let result: Bounds | null = null;
  for (const element of elements) {
    const b = getElementBounds(element);
    result = result
      ? {
          minX: Math.min(result.minX, b.minX),
          minY: Math.min(result.minY, b.minY),
          maxX: Math.max(result.maxX, b.maxX),
          maxY: Math.max(result.maxY, b.maxY),
        }
      : b;
  }
  return result;
}
