import { nanoid } from "nanoid";
import type { CanvasElement } from "./element.js";

// Groups (PRD ED-6). groupIds is ordered innermost first, outermost last. Clicking a grouped
// element selects its outermost group.

export function outermostGroupId(element: CanvasElement): string | undefined {
  return element.groupIds[element.groupIds.length - 1];
}

/**
 * Adds one new outermost group id to every element (needs two or more live elements).
 * Returns changed copies; an element that already has the id is left alone, so groupIds
 * never contain duplicates.
 */
export function groupElements(
  elements: readonly CanvasElement[],
  groupId: string = nanoid(),
): CanvasElement[] {
  const live = elements.filter((el) => !el.isDeleted);
  if (live.length < 2) return [];
  return live
    .filter((el) => !el.groupIds.includes(groupId))
    .map((el) => ({ ...el, groupIds: [...el.groupIds, groupId] }));
}

/** Removes the outermost group id. Returns changed copies of grouped elements only. */
export function ungroupElements(elements: readonly CanvasElement[]): CanvasElement[] {
  return elements
    .filter((el) => !el.isDeleted && el.groupIds.length > 0)
    .map((el) => ({ ...el, groupIds: el.groupIds.slice(0, -1) }));
}

/**
 * The ids plus every member of their outermost groups. Locked and deleted elements are
 * never included (they cannot be selected).
 */
export function expandToGroups(
  ids: Iterable<string>,
  all: ReadonlyMap<string, CanvasElement>,
): Set<string> {
  const selectable = (el: CanvasElement | undefined): el is CanvasElement =>
    !!el && !el.isDeleted && !el.locked;
  const result = new Set<string>();
  const groups = new Set<string>();
  for (const id of ids) {
    const element = all.get(id);
    if (!selectable(element)) continue;
    result.add(id);
    const group = outermostGroupId(element);
    if (group) groups.add(group);
  }
  if (groups.size === 0) return result;
  for (const element of all.values()) {
    if (selectable(element) && element.groupIds.some((g) => groups.has(g))) result.add(element.id);
  }
  return result;
}
