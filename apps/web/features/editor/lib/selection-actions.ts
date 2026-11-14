import { expandToGroups } from "@repo/common";
import type { CanvasElement } from "@repo/common";

// Whether the style panel's Group and Ungroup buttons can act. Same input as the store's
// groupSelected / ungroupSelected: the selection grown to whole groups (live, unlocked).

function selectedLive(
  selectedIds: ReadonlySet<string>,
  elements: ReadonlyMap<string, CanvasElement>,
): CanvasElement[] {
  const result: CanvasElement[] = [];
  for (const id of expandToGroups(selectedIds, elements)) {
    const element = elements.get(id);
    if (element && !element.isDeleted) result.push(element);
  }
  return result;
}

/** groupElements needs two or more live elements. */
export function canGroup(
  selectedIds: ReadonlySet<string>,
  elements: ReadonlyMap<string, CanvasElement>,
): boolean {
  return selectedLive(selectedIds, elements).length >= 2;
}

/** ungroupElements changes only elements that are in a group. */
export function canUngroup(
  selectedIds: ReadonlySet<string>,
  elements: ReadonlyMap<string, CanvasElement>,
): boolean {
  return selectedLive(selectedIds, elements).some((element) => element.groupIds.length > 0);
}
