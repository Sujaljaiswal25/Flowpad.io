import { recomputeBoundArrows } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import type { MoveOffset } from "./element-props";

// Live preview of bound arrows while shapes are dragged or transformed (LLD 8.6). It runs the
// same recompute as commit(), on the previewed shapes, without committing anything.

/** The elements with these ids, shifted by the not-yet-committed move offset. */
export function movedByOffset(
  elements: ReadonlyMap<string, CanvasElement>,
  ids: readonly string[],
  offset: MoveOffset,
): CanvasElement[] {
  const moved: CanvasElement[] = [];
  for (const id of ids) {
    const element = elements.get(id);
    if (element) moved.push({ ...element, x: element.x + offset.dx, y: element.y + offset.dy });
  }
  return moved;
}

/**
 * The bound arrows (`boundArrowIds`, found when the gesture started) as they look with the
 * previewed shapes, by id. Only arrows that differ from the scene are returned.
 */
export function previewBoundArrows(
  elements: ReadonlyMap<string, CanvasElement>,
  previewed: readonly CanvasElement[],
  boundArrowIds: readonly string[],
): Map<string, CanvasElement> {
  if (previewed.length === 0) return new Map();
  // A small scene: only the previewed shapes and their arrows are needed.
  const local = new Map<string, CanvasElement>();
  for (const element of previewed) local.set(element.id, element);
  for (const id of boundArrowIds) {
    const arrow = elements.get(id);
    if (arrow) local.set(id, arrow);
  }
  // Previewed elements themselves (an arrow inside a transformed selection) are drawn by
  // whoever previews them; only the bound arrows found at the start are returned.
  const bound = new Set(boundArrowIds);
  const arrows = recomputeBoundArrows(
    local,
    previewed.map((el) => el.id),
  ).filter((arrow) => bound.has(arrow.id));
  return new Map(arrows.map((arrow) => [arrow.id, arrow]));
}
