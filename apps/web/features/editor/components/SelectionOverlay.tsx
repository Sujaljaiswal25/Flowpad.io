"use client";

import { getSelectionBounds } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { useMemo } from "react";
import { Group, Rect } from "react-konva";
import { groupProps } from "../lib/element-props";
import type { MoveOffset } from "../lib/element-props";
import { moveOffset } from "../store/editor-store";
import { useEditorStore } from "../store/editor-store-context";
import { getCanvasTheme } from "@/shared/theme";
import { useRenderTheme } from "../lib/render-theme";

/** Outline padding on screen. */
const OUTLINE_PADDING_PX = 4;

/**
 * Selection outlines and the selection box, in the interaction layer. Lines stay 1 px at
 * any zoom (strokeScaleEnabled false). Elements being moved are shifted by the move offset.
 */
export function SelectionOverlay({ handlesShown }: { handlesShown: boolean }) {
  const elements = useEditorStore((state) => state.elements);
  const selectedIds = useEditorStore((state) => state.selectedIds);
  const move = useEditorStore((state) => state.move);
  const box = useEditorStore((state) => state.selectionBox);
  const scale = useEditorStore((state) => state.viewport.scale);
  const transforming = useEditorStore((state) => state.transform !== null);
  const colors = getCanvasTheme(useRenderTheme());

  const selected = useMemo(() => {
    const list: CanvasElement[] = [];
    for (const id of selectedIds) {
      const element = elements.get(id);
      if (element && !element.isDeleted) list.push(element);
    }
    return list;
  }, [elements, selectedIds]);

  const offset = useMemo(() => moveOffset({ move }), [move]);
  const offsetFor = (id: string): MoveOffset | undefined =>
    offset && move?.ids.includes(id) ? offset : undefined;
  const pad = OUTLINE_PADDING_PX / scale;
  // The Transformer (or endpoint handles) already frames a single element and the whole
  // multi-selection; during a transform the data-based outlines would be stale.
  const outlines = transforming || (handlesShown && selected.length === 1) ? [] : selected;
  const all = selected.length > 1 && !handlesShown ? getSelectionBounds(selected) : null;
  const allOffset = offset && move ? offset : { dx: 0, dy: 0 };

  return (
    <>
      {outlines.map((element) => (
        <Group
          key={element.id}
          id={`selection-${element.id}`}
          {...groupProps(element, offsetFor(element.id))}
          opacity={1}
          listening={false}
        >
          <Rect
            name="selection-outline"
            x={-pad}
            y={-pad}
            width={element.width + pad * 2}
            height={element.height + pad * 2}
            stroke={colors.selection}
            strokeWidth={1}
            strokeScaleEnabled={false}
            perfectDrawEnabled={false}
          />
        </Group>
      ))}
      {all && (
        <Rect
          name="selection-bounds"
          x={all.minX - pad * 2 + allOffset.dx}
          y={all.minY - pad * 2 + allOffset.dy}
          width={all.maxX - all.minX + pad * 4}
          height={all.maxY - all.minY + pad * 4}
          stroke={colors.selection}
          strokeWidth={1}
          dash={[4, 4]}
          listening={false}
          strokeScaleEnabled={false}
          perfectDrawEnabled={false}
        />
      )}
      {box && (
        <Rect
          name="selection-box"
          x={box.minX}
          y={box.minY}
          width={box.maxX - box.minX}
          height={box.maxY - box.minY}
          fill={colors.selectionBoxFill}
          listening={false}
          stroke={colors.selection}
          strokeWidth={1}
          strokeScaleEnabled={false}
          perfectDrawEnabled={false}
        />
      )}
    </>
  );
}
