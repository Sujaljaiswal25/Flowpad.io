import { boxFromDrag, createElement, isTooSmall, linearFromPoints, snapAngle } from "@repo/common";
import type { CanvasElement, Point } from "@repo/common";
import type { CurrentStyle } from "../store/editor-store";
import type { Tool } from "../store/tools";

// Draw tools (LLD 8.5 item 1): pointerdown starts a draft at the scene point, pointermove
// updates it, pointerup finishes it. Pure functions; the store and the pointer hook use them.

export const DRAW_TOOLS = ["rectangle", "diamond", "ellipse", "arrow", "line"] as const;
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
    case "arrow":
      // Missing arrowheads mean none (LLD 8.4), so the arrow tool sets the end head.
      return createElement(
        {
          type: "arrow",
          ...base,
          points: [
            [0, 0],
            [0, 0],
          ],
          endArrowhead: "arrow",
        },
        existing,
      );
  }
}

/**
 * The draft dragged from `start` to `point` (scene). Shift keeps rectangles, ellipses and
 * diamonds square and snaps lines and arrows to 15 degrees. Id and version stay the same.
 */
export function updateDraft(
  draft: CanvasElement,
  start: Point,
  point: Point,
  shift: boolean,
): CanvasElement {
  if (draft.type === "line" || draft.type === "arrow") {
    const end = shift ? snapAngle(start, point) : point;
    return { ...draft, ...linearFromPoints(start, end) };
  }
  return { ...draft, ...boxFromDrag(start, point, shift) };
}

/** The element to commit, or null if it is under 3 px on screen (a click, not a drawing). */
export function finishDraft(draft: CanvasElement, scale: number): CanvasElement | null {
  return isTooSmall(draft.width, draft.height, scale) ? null : draft;
}
