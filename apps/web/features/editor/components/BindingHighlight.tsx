"use client";

import { getDiamondPoints, isBindable } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { Ellipse, Group, Line, Rect } from "react-konva";
import { groupProps } from "../lib/element-props";
import { useEditorStore } from "../store/editor-store-context";
import { getCanvasTheme } from "@/shared/theme";
import { useRenderTheme } from "../lib/render-theme";

/** Highlight stroke width on screen. */
const HIGHLIGHT_WIDTH_PX = 3;

/** The shape the dragged arrow end would bind to (draft end or edited endpoint), if any. */
function bindingTargetId(state: {
  draft: CanvasElement | null;
  pointEdit: { index: number; preview: CanvasElement } | null;
}): string | null {
  const { draft, pointEdit } = state;
  if (draft?.type === "arrow") return draft.endBinding?.elementId ?? null;
  if (pointEdit?.preview.type === "arrow") {
    const binding =
      pointEdit.index === 0 ? pointEdit.preview.startBinding : pointEdit.preview.endBinding;
    return binding?.elementId ?? null;
  }
  return null;
}

/**
 * Outline of the shape an arrow end being drawn or edited will bind to (LLD 8.6), in the
 * interaction layer: rotated with the shape, 3 px at any zoom, never hit.
 */
export function BindingHighlight() {
  const targetId = useEditorStore(bindingTargetId);
  const target = useEditorStore((state) => (targetId ? state.elements.get(targetId) : undefined));
  const highlight = getCanvasTheme(useRenderTheme()).bindingHighlight;
  if (!target || !isBindable(target)) return null;
  const stroke = {
    stroke: highlight,
    strokeWidth: HIGHLIGHT_WIDTH_PX,
    strokeScaleEnabled: false,
    opacity: 0.6,
    perfectDrawEnabled: false,
  };
  const { width: w, height: h } = target;
  return (
    <Group name="binding-highlight" {...groupProps(target)} opacity={1} listening={false}>
      {target.type === "rectangle" && (
        <Rect width={w} height={h} cornerRadius={target.roundness ?? 0} {...stroke} />
      )}
      {target.type === "ellipse" && (
        <Ellipse x={w / 2} y={h / 2} radiusX={w / 2} radiusY={h / 2} {...stroke} />
      )}
      {target.type === "diamond" && (
        <Line points={getDiamondPoints(target).flatMap((p) => [p.x, p.y])} closed {...stroke} />
      )}
    </Group>
  );
}
