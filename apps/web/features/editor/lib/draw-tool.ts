import {
  FREEDRAW_SIMPLIFY_PX,
  MAX_FREEDRAW_POINTS,
  boxFromDrag,
  createElement,
  isTooSmall,
  linearFromPoints,
  normalizeFreedraw,
  shouldAddFreedrawPoint,
  simplifyPoints,
  snapAngle,
} from "@repo/common";
import type { CanvasElement, Point } from "@repo/common";
import type { CurrentStyle } from "../store/editor-store";
import type { Tool } from "../store/tools";

// Draw tools (LLD 8.5 item 1): pointerdown starts a draft at the scene point, pointermove
// updates it, pointerup finishes it. Pure functions; the store and the pointer hook use them.

export const DRAW_TOOLS = ["rectangle", "diamond", "ellipse", "arrow", "line", "freedraw"] as const;
export type DrawTool = (typeof DRAW_TOOLS)[number];

export function isDrawTool(tool: Tool): tool is DrawTool {
  return (DRAW_TOOLS as readonly string[]).includes(tool);
}

/** A zero-size element at `point` (scene) in the current style, above `existing`. */
export function startDraft(
  tool: DrawTool,
  point: Point,
  style: CurrentStyle,
  existing: Iterable<CanvasElement>,
): CanvasElement {
  const base = {
    x: point.x,
    y: point.y,
    strokeColor: style.strokeColor,
    fillColor: style.fillColor,
    strokeWidth: style.strokeWidth,
    strokeStyle: style.strokeStyle,
    opacity: style.opacity,
  };
  switch (tool) {
    case "rectangle":
      return createElement({ type: "rectangle", ...base, roundness: style.roundness }, existing);
    case "diamond":
    case "ellipse":
      return createElement({ type: tool, ...base }, existing);
    case "line":
      return createElement(
        {
          type: "line",
          ...base,
          points: [
            [0, 0],
            [0, 0],
          ],
        },
        existing,
      );
    case "freedraw":
      // While drawing, points are relative to the origin (x, y) and may be negative; the
      // box is normalized on finish.
      return createElement({ type: "freedraw", ...base, points: [[0, 0]] }, existing);
    case "arrow":
      // Missing arrowheads mean none (LLD 8.4), so the arrow tool always sets both heads
      // explicitly from currentStyle (by default: none at the start, an open end head).
      return createElement(
        {
          type: "arrow",
          ...base,
          points: [
            [0, 0],
            [0, 0],
          ],
          startArrowhead: style.startArrowhead,
          endArrowhead: style.endArrowhead,
        },
        existing,
      );
  }
}

/**
 * The draft dragged from `start` to `point` (scene). Shift keeps rectangles, ellipses and
 * diamonds square and snaps lines and arrows to 15 degrees. Freedraw adds the point unless it
 * is under 1.5 screen px from the previous one (zoom `scale`) or the stroke already has
 * MAX_FREEDRAW_POINTS points. Id and version stay the same.
 */
export function updateDraft(
  draft: CanvasElement,
  start: Point,
  point: Point,
  shift: boolean,
  scale = 1,
): CanvasElement {
  if (draft.type === "freedraw") {
    const points = draft.points ?? [];
    const last = points[points.length - 1] ?? [0, 0];
    const previous = { x: draft.x + last[0], y: draft.y + last[1] };
    if (points.length >= MAX_FREEDRAW_POINTS || !shouldAddFreedrawPoint(previous, point, scale)) {
      return draft;
    }
    return { ...draft, points: [...points, [point.x - draft.x, point.y - draft.y]] };
  }
  if (draft.type === "line" || draft.type === "arrow") {
    const end = shift ? snapAngle(start, point) : point;
    return { ...draft, ...linearFromPoints(start, end) };
  }
  return { ...draft, ...boxFromDrag(start, point, shift) };
}

/**
 * The element to commit, or null if it is under 3 px on screen (a click, not a drawing; a
 * freedraw click draws no dot). Freedraw is simplified (1 screen px) and normalized first.
 */
export function finishDraft(draft: CanvasElement, scale: number): CanvasElement | null {
  const element = draft.type === "freedraw" ? finishFreedraw(draft, scale) : draft;
  return isTooSmall(element.width, element.height, scale) ? null : element;
}

function finishFreedraw(
  draft: Extract<CanvasElement, { type: "freedraw" }>,
  scale: number,
): CanvasElement {
  const scene = (draft.points ?? []).map(([x, y]) => ({ x: draft.x + x, y: draft.y + y }));
  return { ...draft, ...normalizeFreedraw(simplifyPoints(scene, FREEDRAW_SIMPLIFY_PX / scale)) };
}
