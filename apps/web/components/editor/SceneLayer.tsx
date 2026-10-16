"use client";

import { useMemo } from "react";
import { Layer } from "react-konva";
import { visibleInZOrder } from "../../lib/canvas/element-props";
import { moveOffset } from "../../lib/store/editor-store";
import { useEditorStore } from "../../lib/store/editor-store-context";
import { ElementNode } from "./elements/ElementNode";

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
  return (
    <Layer name="scene">
      {ordered.map((element) => (
        <ElementNode
          key={element.id}
          element={element}
          offset={offset && moving.has(element.id) ? offset : undefined}
          hideText={element.id === textEditId}
        />
      ))}
    </Layer>
  );
}
