"use client";

import { Layer } from "react-konva";
import { useEditorStore } from "../../lib/store/editor-store-context";
import { ElementShape } from "./elements/ElementNode";
import { SelectionOverlay } from "./SelectionOverlay";

/**
 * Drawn on every pointer move without touching the scene layer (LLD 8.2). The draft keeps
 * its version while it changes, so it uses the unmemoized ElementShape, not ElementNode.
 */
export function InteractionLayer() {
  const draft = useEditorStore((state) => state.draft);
  return (
    <Layer name="interaction" listening={false}>
      <SelectionOverlay />
      {draft && <ElementShape element={draft} />}
    </Layer>
  );
}
