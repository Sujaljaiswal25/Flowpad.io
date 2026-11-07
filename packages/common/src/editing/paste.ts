import { nanoid } from "nanoid";
import type { Binding, CanvasElement } from "../elements/element.js";
import { createElement, nextZIndex } from "../elements/element-factory.js";
import type { Point } from "../geometry/viewport.js";

// Paste and duplicate (PRD ED-7; LLD 9 "adding assigns new element ids").

/**
 * New elements for a paste: new ids and new group ids (one old group always maps to the
 * same new group), moved by `offset`, at version 1 with new nonces, and stacked above
 * `existing` in their original order. Arrow bindings to pasted elements follow the new ids;
 * bindings to anything else are dropped. Tombstones are skipped.
 */
export function pasteElements(
  elements: readonly CanvasElement[],
  offset: Point,
  existing: Iterable<CanvasElement>,
): CanvasElement[] {
  const live = elements.filter((el) => !el.isDeleted);
  if (live.length === 0) return [];

  const ids = new Map(live.map((el) => [el.id, nanoid()]));
  const groups = new Map<string, string>();
  const mapGroup = (id: string) => {
    let next = groups.get(id);
    if (!next) {
      next = nanoid();
      groups.set(id, next);
    }
    return next;
  };
  const mapBinding = (binding: Binding | null | undefined): Binding | null | undefined => {
    if (!binding) return binding;
    const target = ids.get(binding.elementId);
    return target ? { ...binding, elementId: target } : null;
  };

  // Stack order: by original zIndex, then id, starting above everything that exists.
  const stacked = [...live].sort((a, b) => a.zIndex - b.zIndex || (a.id < b.id ? -1 : 1));
  const base = nextZIndex(existing);
  const zIndex = new Map(stacked.map((el, i) => [el.id, base + i]));

  return live.map((el) => {
    // createElement gives a fresh nonce, version 1 and updatedAt; the rest is copied.
    const fresh = createElement({ type: el.type });
    const next: CanvasElement = {
      ...el,
      id: ids.get(el.id) as string,
      x: el.x + offset.x,
      y: el.y + offset.y,
      groupIds: [...new Set(el.groupIds.map(mapGroup))],
      zIndex: zIndex.get(el.id) as number,
      version: 1,
      versionNonce: fresh.versionNonce,
      updatedAt: fresh.updatedAt,
      isDeleted: false,
    };
    if (next.type === "line" || next.type === "arrow") {
      if ("startBinding" in next) next.startBinding = mapBinding(next.startBinding);
      if ("endBinding" in next) next.endBinding = mapBinding(next.endBinding);
    }
    return next;
  });
}
