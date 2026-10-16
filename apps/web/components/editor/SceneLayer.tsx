"use client";

import { useMemo } from "react";
import { Layer } from "react-konva";
import { movedByOffset, previewBoundArrows } from "../../lib/canvas/binding-preview";
import { visibleInZOrder } from "../../lib/canvas/element-props";
import { moveOffset } from "../../lib/store/editor-store";
import { useEditorStore } from "../../lib/store/editor-store-context";
import { ElementNode, ElementShape } from "./elements/ElementNode";

/** Committed elements, bottom to top by zIndex. Tombstones are not drawn. */
export function SceneLayer() {
  const elements = useEditorStore((state) => state.elements);
  // An endpoint edit draws its preview in the interaction layer; a text element being edited
  // is replaced by the textarea. A shape or arrow being edited is drawn without its text.
  const editingId = useEditorStore((state) => state.pointEdit?.id);
  const textEditId = useEditorStore((state) => state.textEdit?.id);
  const ordered = useMemo(
    () =>
      visibleInZOrder(elements).filter(
        (el) => el.id !== editingId && !(el.id === textEditId && el.type === "text"),
      ),
    [elements, editingId, textEditId],
  );
  // Only elements being moved get an offset, so only they redraw on pointer move.
  const move = useEditorStore((state) => state.move);
  const offset = useMemo(() => moveOffset({ move }), [move]);
  const moving = useMemo(() => new Set(move?.ids), [move?.ids]);
  // Elements the eraser will delete on pointerup are drawn faded (whole groups).
  const erasing = useEditorStore((state) => state.erase?.ids);

  // Arrows bound to dragged or transformed shapes follow them live (LLD 8.6), drawn from
  // preview data between commits. The Transformer moves its own nodes; its preview is
  // updated at most once per animation frame.
  const transform = useEditorStore((state) => state.transform);
  const previewArrows = useMemo(() => {
    if (move && offset && (offset.dx !== 0 || offset.dy !== 0)) {
      return previewBoundArrows(
        elements,
        movedByOffset(elements, move.ids, offset),
        move.boundArrowIds,
      );
    }
    if (transform?.preview) {
      return previewBoundArrows(elements, transform.preview, transform.boundArrowIds);
    }
    return null;
  }, [elements, move, offset, transform]);

  return (
    <Layer name="scene">
      {ordered.map((element) => {
        const preview = previewArrows?.get(element.id);
        // Preview data changes without a new version, so it skips the memoized node.
        if (preview) return <ElementShape key={element.id} element={preview} />;
        return (
          <ElementNode
            key={element.id}
            element={element}
            offset={offset && moving.has(element.id) ? offset : undefined}
            hideText={element.id === textEditId}
            faded={!!erasing?.has(element.id)}
          />
        );
      })}
    </Layer>
  );
}
