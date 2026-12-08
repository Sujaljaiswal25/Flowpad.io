"use client";

import type Konva from "konva";
import { useCallback, useEffect, useRef } from "react";
import { Shape } from "react-konva";
import { getCanvasTheme } from "@/shared/theme";
import { createLaserLoop } from "../lib/laser-loop";
import { laserClock } from "../lib/laser-trail";
import type { LaserTrails as Trails } from "../lib/laser-trail";
import { useRenderTheme } from "../lib/render-theme";

/**
 * Laser pointer trails (PRD COL-11, LLD 8.2) in the overlay layer, which never listens. One
 * custom shape draws every trail straight from `trails`: no React state and no store update
 * per frame, and only the overlay layer redraws (never the scene layer). The frame loop runs
 * only while a trail is visible and stops on unmount. Widths are screen px, so they are
 * divided by the zoom (the shape draws in scene coordinates).
 */
export function LaserTrails({ trails }: { trails: Trails }) {
  const shapeRef = useRef<Konva.Shape>(null);
  const color = getCanvasTheme(useRenderTheme()).laser;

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

  const sceneFunc = useCallback(
    (context: Konva.Context, shape: Konva.Shape) => {
      const zoom = shape.getAbsoluteScale().x;
      context.setAttr("lineCap", "round");
      context.setAttr("strokeStyle", color);
      context.setAttr("fillStyle", color);
      for (const { segments } of trails.segments(laserClock())) {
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
    [trails, color],
  );

  return (
    <Shape ref={shapeRef} sceneFunc={sceneFunc} listening={false} perfectDrawEnabled={false} />
  );
}
