"use client";

import type { Bounds, CanvasElement } from "@repo/common";
import type Konva from "konva";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Layer, Rect, Stage } from "react-konva";
import { EXPORT_BACKGROUND } from "@/shared/theme";
import { ElementShape, RenderThemeContext } from "@/features/editor";

export interface ExportStageProps {
  elements: readonly CanvasElement[];
  /** Export bounds (padding included), in scene coordinates. */
  bounds: Bounds;
  /** Stage size at scale 1 (exportPixelSize(bounds, 1)). */
  width: number;
  height: number;
  background: boolean;
  /** Called once every node exists (after the Konva tree has committed). */
  onReady(stage: Konva.Stage): void;
}

/**
 * The off-screen stage for image export (LLD 9): scene coordinates shifted so the bounds
 * start at 0, one non-listening layer, the editor's own element renderers (ElementShape),
 * no culling, no selection UI and no viewport. Always the LIGHT theme (rule U3), whatever
 * the app shows: it has no theme option, provides "light" and passes it to every element, so
 * PNG exports and thumbnails (exportPng) never see the user's theme.
 */
export function ExportStage({
  elements,
  bounds,
  width,
  height,
  background,
  onReady,
}: ExportStageProps) {
  const layerRef = useRef<Konva.Layer>(null);
  return (
    <RenderThemeContext.Provider value="light">
      <Stage width={width} height={height} x={-bounds.minX} y={-bounds.minY} listening={false}>
        <Layer ref={layerRef} listening={false}>
          {background && (
            <Rect
              x={bounds.minX}
              y={bounds.minY}
              width={width}
              height={height}
              fill={EXPORT_BACKGROUND}
              perfectDrawEnabled={false}
            />
          )}
          {elements.map((element) => (
            <ElementShape key={element.id} element={element} theme="light" />
          ))}
          <Ready layerRef={layerRef} onReady={onReady} />
        </Layer>
      </Stage>
    </RenderThemeContext.Provider>
  );
}

/** Rendered last inside the layer: its effect runs after every sibling node exists. */
function Ready({
  layerRef,
  onReady,
}: {
  layerRef: RefObject<Konva.Layer | null>;
  onReady(stage: Konva.Stage): void;
}) {
  useEffect(() => {
    const stage = layerRef.current?.getStage();
    if (stage) onReady(stage);
  }, [layerRef, onReady]);
  return null;
}
