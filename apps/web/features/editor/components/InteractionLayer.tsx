"use client";

import type { CanvasElement } from "@repo/common";
import { memo, useMemo } from "react";
import { Group, Layer } from "react-konva";
import { handlesShown } from "../lib/read-only-ui";
import { useRenderTheme } from "../lib/render-theme";
import { useEditorStore } from "../store/editor-store-context";
import { ElementShape } from "./elements/ElementNode";
import { BindingHighlight } from "./BindingHighlight";
import { EndpointHandles } from "./EndpointHandles";
import { SelectionOverlay } from "./SelectionOverlay";
import { SelectionTransformer } from "./SelectionTransformer";

/**
 * Drawn on every pointer move without touching the scene layer (LLD 8.2): selection
 * outlines and box, the Transformer or endpoint handles, the endpoint-edit preview and the
 * draft. The layer listens, but only the Transformer anchors and the endpoint handles can be
 * hit; everything else is listening={false}. The draft and preview change without a new
 * version, so they use the unmemoized ElementShape.
 */
export const InteractionLayer = memo(function InteractionLayer() {
  const draft = useEditorStore((state) => state.draft);
  const elements = useEditorStore((state) => state.elements);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const tool = useEditorStore((state) => state.tool);
  const moving = useEditorStore((state) => state.move !== null);
  const pointEdit = useEditorStore((state) => state.pointEdit);
  const editingText = useEditorStore((state) => state.textEdit !== null);
  const canEdit = useEditorStore((state) => state.canEdit);
  const theme = useRenderTheme();

  const selected = useMemo(() => {
    const list: CanvasElement[] = [];
    for (const id of selectedIds) {
      const element = elements.get(id);
      if (element && !element.isDeleted && !element.locked) list.push(element);
    }
    return list;
  }, [elements, selectedIds]);

  // Handles only with the select tool, not while the selection is moved or text is edited,
  // and never for a viewer (outline only; the Transformer is not even mounted).
  const showHandles = handlesShown({
    tool,
    moving,
    editingText,
    selectedCount: selected.length,
    canEdit,
  });
  const single = selected.length === 1 ? selected[0] : undefined;
  const singleLinear =
    single && (single.type === "line" || single.type === "arrow") ? single : undefined;

  return (
    <Layer name="interaction">
      {!editingText && <SelectionOverlay handlesShown={showHandles} />}
      {showHandles && !singleLinear && <SelectionTransformer selected={selected} />}
      {showHandles && singleLinear && <EndpointHandles element={singleLinear} />}
      <BindingHighlight />
      <Group listening={false}>
        {pointEdit && <ElementShape element={pointEdit.preview} theme={theme} />}
        {draft && <ElementShape element={draft} theme={theme} />}
      </Group>
    </Layer>
  );
});
