"use client";

import { useMemo } from "react";
import { Layer } from "react-konva";
import { visibleInZOrder } from "../../lib/canvas/element-props";
import { useEditorStore } from "../../lib/store/editor-store-context";
import { ElementNode } from "./elements/ElementNode";

/** Committed elements, bottom to top by zIndex. Tombstones are not drawn. */
export function SceneLayer() {
  const elements = useEditorStore((state) => state.elements);
  const ordered = useMemo(() => visibleInZOrder(elements), [elements]);
  return (
    <Layer name="scene">
      {ordered.map((element) => (
        <ElementNode key={element.id} element={element} />
      ))}
    </Layer>
  );
}
