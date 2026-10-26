import type { CanvasElement } from "../elements/element.js";
import { expandToGroups, outermostGroupId } from "./groups.js";

// Layer order (PRD ED-9; LLD 3.1). The selection moves as one block and keeps its own order.
// Moved elements get fractional zIndex values between their new neighbours, so only they
// change. If the gap gets too small for floating point, everything is renumbered 1..n.
// Groups stay together: the selection is grown to whole groups, and another group counts
// as one unit when finding the next element to jump past.

/** Smallest step between new zIndex values before renumbering everything. */
const MIN_Z_STEP = 1e-6;

type Placement = "front" | "back" | "forward" | "backward";

function liveInOrder(all: Iterable<CanvasElement>): CanvasElement[] {
  return [...all]
    .filter((el) => !el.isDeleted)
    .sort((a, b) => a.zIndex - b.zIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Index range (in `others`) of the unit containing others[index]: its whole group, if any. */
function unitRange(others: CanvasElement[], index: number): [number, number] {
  const group = outermostGroupId(others[index] as CanvasElement);
  if (!group) return [index, index];
  let low = index;
  let high = index;
  others.forEach((el, i) => {
    if (el.groupIds.includes(group)) {
      low = Math.min(low, i);
      high = Math.max(high, i);
    }
  });
  return [low, high];
}

function reorder(
  all: readonly CanvasElement[],
  selectedIds: ReadonlySet<string>,
  placement: Placement,
): CanvasElement[] {
  const ordered = liveInOrder(all);
  const byId = new Map(ordered.map((el) => [el.id, el]));
  const selected = expandToGroups(selectedIds, byId);
  const block = ordered.filter((el) => selected.has(el.id));
  if (block.length === 0) return [];
  const others = ordered.filter((el) => !selected.has(el.id));

  // Where the block goes, as an index into `others` (it is inserted before others[at]).
  let at: number;
  if (placement === "front") at = others.length;
  else if (placement === "back") at = 0;
  else if (placement === "forward") {
    const top = block[block.length - 1] as CanvasElement;
    const next = others.findIndex(
      (el) => el.zIndex > top.zIndex || (el.zIndex === top.zIndex && el.id > top.id),
    );
    if (next === -1) return [];
    at = unitRange(others, next)[1] + 1;
  } else {
    const bottom = block[0] as CanvasElement;
    let prev = -1;
    others.forEach((el, i) => {
      if (el.zIndex < bottom.zIndex || (el.zIndex === bottom.zIndex && el.id < bottom.id)) prev = i;
    });
    if (prev === -1) return [];
    at = unitRange(others, prev)[0];
  }

  const finalOrder = [...others.slice(0, at), ...block, ...others.slice(at)];
  if (finalOrder.every((el, i) => el === ordered[i])) return [];

  const lower = others[at - 1]?.zIndex;
  const upper = others[at]?.zIndex;
  const n = block.length;
  let values: number[];
  if (lower !== undefined && upper !== undefined) {
    const step = (upper - lower) / (n + 1);
    values = step >= MIN_Z_STEP ? block.map((_, i) => lower + step * (i + 1)) : [];
  } else if (lower !== undefined) {
    values = block.map((_, i) => lower + i + 1);
  } else if (upper !== undefined) {
    values = block.map((_, i) => upper - (n - i));
  } else {
    values = block.map((_, i) => i + 1);
  }

  if (values.length === 0) {
    // Out of precision: renumber everything in the final order.
    return finalOrder
      .map((el, i) => (el.zIndex === i + 1 ? null : { ...el, zIndex: i + 1 }))
      .filter((el): el is CanvasElement => el !== null);
  }
  return block.map((el, i) => ({ ...el, zIndex: values[i] as number }));
}

export const bringToFront = (all: readonly CanvasElement[], ids: ReadonlySet<string>) =>
  reorder(all, ids, "front");
export const sendToBack = (all: readonly CanvasElement[], ids: ReadonlySet<string>) =>
  reorder(all, ids, "back");
export const bringForward = (all: readonly CanvasElement[], ids: ReadonlySet<string>) =>
  reorder(all, ids, "forward");
export const sendBackward = (all: readonly CanvasElement[], ids: ReadonlySet<string>) =>
  reorder(all, ids, "backward");
