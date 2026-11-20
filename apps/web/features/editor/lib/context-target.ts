import type { CanvasElement, Point } from "@repo/common";
import { sceneOrder } from "./scene-selectors";
import { topmostHit } from "./selection";

// Which canvas context menu a right-click opens, and when it opens none (task U6.7). Right-click
// never changes the selection (the tools ignore every non-primary button), so the kind comes
// from what is under the pointer.

export type ContextMenuKind = "selection" | "canvas";

/**
 * "selection" when the pointer is over one of the selected elements (hit-tested like the
 * select tool: geometry, 6 screen px of tolerance, locked and deleted elements never), else
 * "canvas": empty space, or an element that is not part of the selection.
 */
export function contextMenuKind(input: {
  elements: ReadonlyMap<string, CanvasElement>;
  selectedIds: ReadonlySet<string>;
  /** The pointer in scene coordinates. */
  point: Point;
  scale: number;
}): ContextMenuKind {
  const { elements, selectedIds, point, scale } = input;
  if (selectedIds.size === 0) return "canvas";
  const hit = topmostHit(sceneOrder(elements), point, scale);
  return hit !== null && selectedIds.has(hit) ? "selection" : "canvas";
}

/**
 * The menu does nothing while a gesture or an edit is running (draft, move, transform, text
 * edit, eraser) or while the primary button is held (`buttons` bit 1).
 */
export function contextMenuBlocked(state: { busy: boolean; buttons: number }): boolean {
  return state.busy || (state.buttons & 1) !== 0;
}
