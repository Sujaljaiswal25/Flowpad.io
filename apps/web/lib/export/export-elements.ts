import { expandToGroups } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { visibleInZOrder } from "../canvas/element-props";

/**
 * What an export draws (LLD 9): every live element, or the selection grown to whole groups
 * (locked members included: they can only be selected through their group). zIndex order,
 * tombstones skipped. No culling: exports ignore the viewport.
 */
export function elementsToExport(
  elements: ReadonlyMap<string, CanvasElement>,
  selectedIds: ReadonlySet<string>,
  selectionOnly: boolean,
): CanvasElement[] {
  const all = visibleInZOrder(elements);
  if (!selectionOnly) return all;
  const chosen = expandToGroups(selectedIds, elements, { includeLocked: true });
  return all.filter((el) => chosen.has(el.id));
}
