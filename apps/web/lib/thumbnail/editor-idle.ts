import type { EditorState } from "../store/editor-store";

type GestureState = Pick<
  EditorState,
  "draft" | "move" | "transform" | "pointEdit" | "textEdit" | "erase" | "historyGroup"
>;

/** No gesture, text edit or open history group (a thumbnail must not compete with editing). */
export function isEditorIdle(state: GestureState): boolean {
  const { draft, move, transform, pointEdit, textEdit, erase, historyGroup } = state;
  return !(draft || move || transform || pointEdit || textEdit || erase || historyGroup);
}
