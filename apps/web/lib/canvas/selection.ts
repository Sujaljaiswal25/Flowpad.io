import { boxesIntersect, expandBounds, getElementBounds, pointInElement } from "@repo/common";
import type { Bounds, CanvasElement, Point } from "@repo/common";

// Select tool logic (LLD 8.5 item 3): geometry hit-testing, box selection and the
// click/Shift-click rules. Pure; the pointer hook and the store use these.

/** Click tolerance on screen; divided by the zoom to get scene units. */
export const HIT_TOLERANCE_PX = 6;

function isSelectable(element: CanvasElement): boolean {
  return !element.isDeleted && !element.locked;
}

function contains(bounds: Bounds, point: Point): boolean {
  return (
    point.x >= bounds.minX &&
    point.x <= bounds.maxX &&
    point.y >= bounds.minY &&
    point.y <= bounds.maxY
  );
}

/**
 * The top-most selectable element under `point` (scene), or null. `ordered` is bottom to
 * top (visibleInZOrder). A cheap bounds check runs before the exact geometry test.
 */
export function topmostHit(
  ordered: readonly CanvasElement[],
  point: Point,
  scale: number,
): string | null {
  const tolerance = HIT_TOLERANCE_PX / scale;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const element = ordered[i] as CanvasElement;
    if (!isSelectable(element)) continue;
    const margin = tolerance + element.strokeWidth / 2;
    if (!contains(expandBounds(getElementBounds(element), margin), point)) continue;
    if (pointInElement(element, point, tolerance)) return element.id;
  }
  return null;
}

/** Normalized bounds of the box between two corners. */
export function boundsFromPoints(a: Point, b: Point): Bounds {
  return {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
}

/** Selectable elements whose rotated bounds intersect the box. */
export function idsInBox(elements: Iterable<CanvasElement>, box: Bounds): string[] {
  const ids: string[] = [];
  for (const element of elements) {
    if (isSelectable(element) && boxesIntersect(getElementBounds(element), box)) {
      ids.push(element.id);
    }
  }
  return ids;
}

const unitOf = (hit: string | readonly string[]): readonly string[] =>
  typeof hit === "string" ? [hit] : hit;

/**
 * Selection after pressing on a hit unit: one element, or a grouped element with its whole
 * group (expandToGroups). Without Shift an unselected unit becomes the only selection and a
 * fully selected one keeps the selection (to drag them all). Shift toggles the whole unit;
 * the selection can be dragged unless the unit was just removed. A partly selected unit
 * counts as unselected.
 */
export function selectionAfterPointerDown(
  selected: ReadonlySet<string>,
  hit: string | readonly string[],
  shift: boolean,
): { selected: Set<string>; canDrag: boolean } {
  const unit = unitOf(hit);
  const allSelected = unit.every((id) => selected.has(id));
  const next = new Set(selected);
  if (shift) {
    if (allSelected) {
      for (const id of unit) next.delete(id);
      return { selected: next, canDrag: false };
    }
    for (const id of unit) next.add(id);
    return { selected: next, canDrag: true };
  }
  if (allSelected) return { selected: next, canDrag: true };
  return { selected: new Set(unit), canDrag: true };
}

/**
 * Selection after releasing on a hit unit: a plain click (no drag, no Shift) on one unit of
 * a larger selection selects only that unit. Null means no change.
 */
export function selectionAfterRelease(
  selected: ReadonlySet<string>,
  hit: string | readonly string[],
  shift: boolean,
  dragged: boolean,
): Set<string> | null {
  const unit = unitOf(hit);
  if (dragged || shift || selected.size <= unit.length) return null;
  if (!unit.every((id) => selected.has(id))) return null;
  return new Set(unit);
}
