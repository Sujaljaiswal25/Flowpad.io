"use client";

import type Konva from "konva";
import { useCallback, useEffect, useRef } from "react";
import { Shape } from "react-konva";
import { getCanvasTheme } from "@/shared/theme";
import { createLaserLoop } from "../lib/laser-loop";
import { LOCAL_LASER_KEY, followRemoteCursors, laserClock } from "../lib/laser-trail";
import type { LaserTrails as Trails } from "../lib/laser-trail";
import { useRenderTheme } from "../lib/render-theme";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";

/**
 * Laser pointer trails (PRD COL-11, LLD 8.2) in the overlay layer, which never listens. One
 * custom shape draws every trail straight from `trails`: no React state and no store update
 * per frame, and only the overlay layer redraws (never the scene layer). The frame loop runs
 * only while a trail is visible and stops on unmount. Widths are screen px, so they are
 * divided by the zoom (the shape draws in scene coordinates). Other users' trails come from
 * their cursors (`remoteCursors`) and are drawn in their presence colour; a trail whose user
 * is not in `collaborators` is not drawn, like their cursor.
 */
export function LaserTrails({ trails }: { trails: Trails }) {
  const store = useEditorStoreApi();
  const shapeRef = useRef<Konva.Shape>(null);
  const ownColor = getCanvasTheme(useRenderTheme()).laser;
  const collaborators = useEditorStore((state) => state.collaborators);

  useEffect(() => {
    const loop = createLaserLoop({
      prune: (now) => trails.prune(now),
      draw: () => shapeRef.current?.getLayer()?.batchDraw(),
      now: laserClock,
    });
    const unsubscribe = trails.subscribe(loop.kick);
    // A remount (StrictMode, theme change) may find a trail still fading.
    loop.kick();
    return () => {
      unsubscribe();
      loop.dispose();
    };
  }, [trails]);

  useEffect(
    () =>
      store.subscribe((state, prev) => {
        if (state.remoteCursors === prev.remoteCursors) return;
        followRemoteCursors(
          trails,
          prev.remoteCursors,
          state.remoteCursors,
          laserClock(),
          state.viewport.scale,
        );
      }),
    [store, trails],
  );

  const sceneFunc = useCallback(
    (context: Konva.Context, shape: Konva.Shape) => {
      const zoom = shape.getAbsoluteScale().x;
      context.setAttr("lineCap", "round");
      for (const { key, segments } of trails.segments(laserClock())) {
        const color = key === LOCAL_LASER_KEY ? ownColor : collaborators.get(key)?.color;
        if (color === undefined) continue;
        context.setAttr("strokeStyle", color);
        context.setAttr("fillStyle", color);
        for (const s of segments) {
          const width = s.width / zoom;
          context.beginPath();
          if (s.x1 === s.x2 && s.y1 === s.y2) {
            context.arc(s.x1, s.y1, width / 2, 0, Math.PI * 2);
            context.fill();
          } else {
            context.setAttr("lineWidth", width);
            context.moveTo(s.x1, s.y1);
            context.lineTo(s.x2, s.y2);
            context.stroke();
          }
        }
      }
    },
    [trails, ownColor, collaborators],
  );

  return (
    <Shape ref={shapeRef} sceneFunc={sceneFunc} listening={false} perfectDrawEnabled={false} />
  );
}
