"use client";

import { Layer, Stage } from "react-konva";
import type Konva from "konva";
import { useRef, useState } from "react";
import type { RefObject } from "react";
import { gridBackground } from "../lib/grid";
import { createLaserTrails } from "../lib/laser-trail";
import { canvasCursor } from "../lib/read-only-ui";
import { prefersReducedMotion } from "../lib/reduced-motion";
import { useEditorStore } from "../store/editor-store-context";
import { useTheme } from "@/shared/ui/ThemeProvider";
import { RenderThemeContext } from "../lib/render-theme";
import styles from "./Canvas.module.css";
import { InteractionLayer } from "./InteractionLayer";
import { LaserTrails } from "./LaserTrails";
import { RemoteCursors } from "./RemoteCursors";
import { SceneLayer } from "./SceneLayer";
import { TextEditor } from "./TextEditor";
import type { Size } from "../hooks/use-container-size";
import { useCanvasFocus } from "../hooks/use-canvas-focus";
import { usePan } from "../hooks/use-pan";
import { useShortcuts } from "../hooks/use-shortcuts";
import { useClipboard } from "../hooks/use-clipboard";
import { useImageDrop } from "../hooks/use-image-drop";
import { useCursorBroadcast } from "../hooks/use-cursor-broadcast";
import { useDrawTool } from "../hooks/use-draw-tool";
import { useEraserTool } from "../hooks/use-eraser-tool";
import { useLaserTool } from "../hooks/use-laser-tool";
import { useSelectTool } from "../hooks/use-select-tool";
import { useTextTool } from "../hooks/use-text-tool";
import { useWheel } from "../hooks/use-wheel";

/**
 * The Konva stage (LLD 8.2). Position and scale always come from the store viewport; the
 * stage is never draggable. The dot grid is a CSS background on the container (tokens
 * --bg-canvas and --canvas-grid-dot). Provides the render theme (rule U3) to the layers and
 * the text editor: the user's resolved theme. The overlay layer (never listening) holds the
 * laser trails under the remote cursors.
 */
export function Canvas({
  containerRef,
  size,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  size: Size;
}) {
  const viewport = useEditorStore((state) => state.viewport);
  const { resolved: theme } = useTheme();
  const tool = useEditorStore((state) => state.tool);
  const canEdit = useEditorStore((state) => state.canEdit);
  const { spaceHeld } = useShortcuts();
  const { panning } = usePan(containerRef, spaceHeld);
  useWheel(containerRef);
  useClipboard();
  useImageDrop(containerRef);
  useCanvasFocus(containerRef);
  useCursorBroadcast(containerRef);
  const stageRef = useRef<Konva.Stage>(null);
  useDrawTool(containerRef, stageRef);
  useEraserTool(containerRef);
  // Laser trails live outside the store: they change every frame and are never elements.
  const [laserTrails] = useState(() => createLaserTrails({ reducedMotion: prefersReducedMotion }));
  useLaserTool(containerRef, laserTrails);
  const { hovering, altHeld } = useSelectTool(containerRef, stageRef);
  useTextTool(containerRef, stageRef);
  const moving = useEditorStore((state) => state.move !== null);
  const duplicating = useEditorStore((state) => !!state.move?.duplicatedIds);

  const cursor = canvasCursor({
    tool,
    canEdit,
    panning,
    spaceHeld,
    moving,
    duplicating,
    hovering,
    altHeld,
  });

  return (
    <div
      ref={containerRef}
      className={styles.container}
      style={{ ...gridBackground(viewport), cursor }}
      role="application"
      aria-label="Drawing canvas"
    >
      <RenderThemeContext.Provider value={theme}>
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
            <Layer name="overlay" listening={false}>
              <LaserTrails trails={laserTrails} />
              <RemoteCursors size={size} />
            </Layer>
          </Stage>
        )}
        <TextEditor />
      </RenderThemeContext.Provider>
    </div>
  );
}
