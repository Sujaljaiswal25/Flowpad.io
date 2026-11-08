"use client";

import { linearPointsInScene } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import type Konva from "konva";
import { useEffect, useRef } from "react";
import { Circle } from "react-konva";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import { getCanvasTheme } from "@/shared/theme";
import { useRenderTheme } from "../lib/render-theme";

const HANDLE_RADIUS_PX = 6;

type LinearElement = Extract<CanvasElement, { type: "line" | "arrow" }>;

function placeHandle(node: Konva.Node, element: LinearElement, index: number) {
  const point = linearPointsInScene(element)[index];
  if (point) node.position(point);
}

/**
 * Two draggable handles on the first and last point of a single selected line or arrow
 * (LLD 8.5 item 5). Dragging previews in the interaction layer; dragend commits.
 */
export function EndpointHandles({ element }: { element: LinearElement }) {
  const store = useEditorStoreApi();
  const pointEdit = useEditorStore((state) => state.pointEdit);
  const scale = useEditorStore((state) => state.viewport.scale);
  const colors = getCanvasTheme(useRenderTheme());
  const handles = useRef<(Konva.Circle | null)[]>([]);

  const shown = pointEdit?.id === element.id ? pointEdit.preview : element;
  const scene = linearPointsInScene(shown);
  const ends = [
    { index: 0, point: scene[0] },
    { index: (element.points?.length ?? 1) - 1, point: scene[scene.length - 1] },
  ];

  // Escape (handled by the shortcut hook) clears pointEdit: stop a running drag too.
  useEffect(() => {
    if (pointEdit) return;
    for (const handle of handles.current) if (handle?.isDragging()) handle.stopDrag();
  }, [pointEdit]);

  const setCursor = (event: Konva.KonvaEventObject<MouseEvent>, cursor: string) => {
    const content = event.target.getStage()?.content;
    if (content) content.style.cursor = cursor;
  };

  return (
    <>
      {ends.map(({ index, point }, i) =>
        point ? (
          <Circle
            key={i}
            ref={(node) => {
              handles.current[i] = node;
            }}
            name="endpoint-handle"
            x={point.x}
            y={point.y}
            radius={HANDLE_RADIUS_PX / scale}
            fill={colors.handleFill}
            stroke={colors.handleStroke}
            strokeWidth={1}
            strokeScaleEnabled={false}
            perfectDrawEnabled={false}
            draggable
            onMouseEnter={(e) => setCursor(e, "pointer")}
            onMouseLeave={(e) => setCursor(e, "")}
            onDragStart={() => store.getState().beginPointEdit(element.id, index)}
            onDragMove={(e) => {
              const state = store.getState();
              // Ctrl/Cmd held: the end does not bind to a shape (Alt is never used for this).
              const bind = !(e.evt.ctrlKey || e.evt.metaKey);
              state.updatePointEdit({ x: e.target.x(), y: e.target.y() }, e.evt.shiftKey, bind);
              // Put the handle on the real (possibly snapped) endpoint. React may pass the
              // same x/y as last render, so react-konva would not reset Konva's drag position.
              const preview = store.getState().pointEdit?.preview;
              if (preview) placeHandle(e.target, preview, index);
            }}
            onDragEnd={(e) => {
              store.getState().endPointEdit();
              const committed = store.getState().elements.get(element.id);
              if (committed?.type === "line" || committed?.type === "arrow") {
                placeHandle(e.target, committed, index);
              }
            }}
          />
        ) : null,
      )}
    </>
  );
}
