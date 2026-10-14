"use client";

import { Layer, Stage } from "react-konva";
import type { RefObject } from "react";
import { gridBackground } from "../../lib/canvas/grid";
import { useEditorStore } from "../../lib/store/editor-store-context";
import styles from "./Canvas.module.css";
import type { Size } from "./use-container-size";
import { usePan } from "./use-pan";
import { useShortcuts } from "./use-shortcuts";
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
  const { spaceHeld } = useShortcuts();
  const { panning } = usePan(containerRef, spaceHeld);
  useWheel(containerRef);

  const cursor = panning ? "grabbing" : spaceHeld || handTool ? "grab" : "default";

  return (
    <div
      ref={containerRef}
      className={styles.container}
      style={{ ...gridBackground(viewport), cursor }}
      role="application"
      aria-label="Drawing canvas"
    >
      {size.width > 0 && size.height > 0 && (
        <Stage
          width={size.width}
          height={size.height}
          x={viewport.x}
          y={viewport.y}
          scaleX={viewport.scale}
          scaleY={viewport.scale}
        >
          <Layer name="scene" />
          <Layer name="interaction" />
          <Layer name="overlay" listening={false} />
        </Stage>
      )}
    </div>
  );
}
