"use client";

import { Stage } from "react-konva";
import type Konva from "konva";
import { useRef } from "react";
import type { RefObject } from "react";
import { gridBackground } from "../../lib/canvas/grid";
import { isDrawTool } from "../../lib/canvas/draw-tool";
import { useEditorStore } from "../../lib/store/editor-store-context";
import { CANVAS_BACKGROUND } from "../../lib/theme";
import styles from "./Canvas.module.css";
import { InteractionLayer } from "./InteractionLayer";
import { RemoteCursors } from "./RemoteCursors";
import { SceneLayer } from "./SceneLayer";
import { TextEditor } from "./TextEditor";
import type { Size } from "./use-container-size";
import { useCanvasFocus } from "./use-canvas-focus";
import { usePan } from "./use-pan";
import { useShortcuts } from "./use-shortcuts";
import { useClipboard } from "./use-clipboard";
import { useCursorBroadcast } from "./use-cursor-broadcast";
import { useDrawTool } from "./use-draw-tool";
import { useEraserTool } from "./use-eraser-tool";
import { useSelectTool } from "./use-select-tool";
import { useTextTool } from "./use-text-tool";
import { useWheel } from "./use-wheel";

/**
 * The Konva stage (LLD 8.2). Position and scale always come from the store viewport; the
 * stage is never draggable. The dot grid is a CSS background on the container.
 */
export function Canvas({
  containerRef,
  size,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  size: Size;
}) {
  const viewport = useEditorStore((state) => state.viewport);
  const handTool = useEditorStore((state) => state.tool === "hand");
  const drawTool = useEditorStore((state) => isDrawTool(state.tool));
  const textTool = useEditorStore((state) => state.tool === "text");
  const eraserTool = useEditorStore((state) => state.tool === "eraser");
  const { spaceHeld } = useShortcuts();
  const { panning } = usePan(containerRef, spaceHeld);
  useWheel(containerRef);
  useClipboard();
  useCanvasFocus(containerRef);
  useCursorBroadcast(containerRef);
  const stageRef = useRef<Konva.Stage>(null);
  useDrawTool(containerRef, stageRef);
  useEraserTool(containerRef);
  const { hovering, altHeld } = useSelectTool(containerRef, stageRef);
  useTextTool(containerRef, stageRef);
  const moving = useEditorStore((state) => state.move !== null);
  const duplicating = useEditorStore((state) => !!state.move?.duplicatedIds);

  const cursor = panning
    ? "grabbing"
    : spaceHeld || handTool
      ? "grab"
      : drawTool || eraserTool
        ? "crosshair"
        : textTool
          ? "text"
          : duplicating || (hovering && altHeld)
            ? "copy"
            : moving || hovering
              ? "move"
              : "default";

  return (
    <div
      ref={containerRef}
      className={styles.container}
      style={{ ...gridBackground(viewport), backgroundColor: CANVAS_BACKGROUND, cursor }}
      role="application"
      aria-label="Drawing canvas"
    >
      {size.width > 0 && size.height > 0 && (
        <Stage
          ref={stageRef}
          width={size.width}
          height={size.height}
          x={viewport.x}
          y={viewport.y}
          scaleX={viewport.scale}
          scaleY={viewport.scale}
        >
          <SceneLayer size={size} />
          <InteractionLayer />
          <RemoteCursors size={size} />
        </Stage>
      )}
      <TextEditor />
    </div>
  );
}
