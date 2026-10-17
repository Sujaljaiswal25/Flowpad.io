import type { CanvasElement } from "@repo/common";
import type { EditorState } from "../store/editor-store";
import { movedByOffset, previewBoundArrows } from "./binding-preview";
import { visibleInZOrder } from "./element-props";

// Store selectors for the scene layer (LLD 8.8). Every selector returns a primitive or a
// reference that stays the same until that element's own data changes, so a commit of one
// element re-renders only that element's node.

type SceneState = Pick<
  EditorState,
  "elements" | "selectedIds" | "move" | "transform" | "pointEdit" | "textEdit" | "erase"
>;

const orderCache = new WeakMap<ReadonlyMap<string, CanvasElement>, readonly CanvasElement[]>();

/** Live elements bottom to top (visibleInZOrder), cached per elements map. */
export function sceneOrder(elements: ReadonlyMap<string, CanvasElement>): readonly CanvasElement[] {
  let ordered = orderCache.get(elements);
  if (!ordered) {
    ordered = visibleInZOrder(elements);
    orderCache.set(elements, ordered);
  }
  return ordered;
}

/** Whether the scene has any live element (dialogs: "nothing to export", Replace hint). */
export function selectHasContent(state: Pick<EditorState, "elements">): boolean {
  return sceneOrder(state.elements).length > 0;
}

/**
 * Ids that are rendered even when off-screen: the Transformer, moves, previews and editors
 * need their nodes (selected, moving, transformed, edited, and arrows bound to them).
 */
export function alwaysRenderedIds(state: SceneState): Set<string> {
  const ids = new Set(state.selectedIds);
  for (const id of state.move?.ids ?? []) ids.add(id);
  for (const id of state.move?.boundArrowIds ?? []) ids.add(id);
  for (const id of state.transform?.ids ?? []) ids.add(id);
  for (const id of state.transform?.boundArrowIds ?? []) ids.add(id);
  if (state.pointEdit) ids.add(state.pointEdit.id);
  if (state.textEdit) ids.add(state.textEdit.id);
  return ids;
}

/** One-entry cache: recomputed only when the elements, move or transform change. */
let previewCache: {
  elements: SceneState["elements"];
  move: SceneState["move"];
  transform: SceneState["transform"];
  result: ReadonlyMap<string, CanvasElement> | null;
} | null = null;

/** Bound arrows following dragged or transformed shapes, drawn from preview data (LLD 8.6). */
export function boundArrowPreviews(state: SceneState): ReadonlyMap<string, CanvasElement> | null {
  const { elements, move, transform } = state;
  if (
    previewCache &&
    previewCache.elements === elements &&
    previewCache.move === move &&
    previewCache.transform === transform
  ) {
    return previewCache.result;
  }
  let result: ReadonlyMap<string, CanvasElement> | null = null;
  if (move) {
    const dx = move.delta.dx - move.committed.dx;
    const dy = move.delta.dy - move.committed.dy;
    if (dx !== 0 || dy !== 0) {
      result = previewBoundArrows(
        elements,
        movedByOffset(elements, move.ids, { dx, dy }),
        move.boundArrowIds,
      );
    }
  } else if (transform?.preview) {
    result = previewBoundArrows(elements, transform.preview, transform.boundArrowIds);
  }
  previewCache = { elements, move, transform, result };
  return result;
}

/** Per-element selectors; each returns a primitive or a stable reference. */
export const elementSelectors = {
  element: (id: string) => (s: SceneState) => s.elements.get(id),
  /** The not-yet-committed move distance, only for elements being moved. */
  offsetX: (id: string) => (s: SceneState) =>
    s.move?.start.has(id) ? s.move.delta.dx - s.move.committed.dx : 0,
  offsetY: (id: string) => (s: SceneState) =>
    s.move?.start.has(id) ? s.move.delta.dy - s.move.committed.dy : 0,
  /** An endpoint edit draws its preview in the interaction layer; a text element being
   * edited is replaced by the textarea. */
  hidden: (id: string) => (s: SceneState) =>
    s.pointEdit?.id === id || (s.textEdit?.id === id && s.elements.get(id)?.type === "text"),
  /** A shape or arrow whose text is being edited is drawn without it. */
  hideText: (id: string) => (s: SceneState) => s.textEdit?.id === id,
  faded: (id: string) => (s: SceneState) => !!s.erase?.ids.has(id),
  preview: (id: string) => (s: SceneState) => boundArrowPreviews(s)?.get(id),
};
