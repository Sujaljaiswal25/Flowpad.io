"use client";

import { screenToScene } from "@repo/common";
import { useEffect } from "react";
import type { RefObject } from "react";
import { LOCAL_LASER_KEY, laserClock } from "../lib/laser-trail";
import type { LaserTrails } from "../lib/laser-trail";
import { toContainerPoint } from "../lib/pointer";
import { useEditorStoreApi } from "../store/editor-store-context";
import { startsOnOverlay } from "./use-draw-tool";

const PRIMARY_BUTTON = 0;

/**
 * Pointer handling for the laser pointer (LLD 8.5 item 8): dragging draws a trail that fades
 * out a moment later. The points go only to `trails`, never to commit or history; the store
 * only learns that the laser is down (`laserActive`), so the cursor broadcast tells the
 * others, who draw the trail too. Letting go, pointercancel, a window blur or another tool
 * (a shortcut, Escape, a role change) end the stroke, which then fades out. Panning stops
 * the event first, so a pan never draws. Viewers may use it: it changes nothing.
 */
export function useLaserTool(
  containerRef: RefObject<HTMLElement | null>,
  trails: LaserTrails,
): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let pointerId: number | null = null;

    const draw = (event: { clientX: number; clientY: number }) => {
      const { viewport } = store.getState();
      const point = screenToScene(
        toContainerPoint(event, container.getBoundingClientRect()),
        viewport,
      );
      trails.add(LOCAL_LASER_KEY, point, laserClock(), viewport.scale);
    };

    const stop = () => {
      if (pointerId === null) return;
      if (container.hasPointerCapture(pointerId)) container.releasePointerCapture(pointerId);
      pointerId = null;
      trails.end(LOCAL_LASER_KEY, laserClock());
      store.getState().setLaserActive(false);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== PRIMARY_BUTTON || pointerId !== null) return;
      if (startsOnOverlay(event.target)) return;
      if (store.getState().tool !== "laser") return;
      event.preventDefault();
      pointerId = event.pointerId;
      container.setPointerCapture(event.pointerId);
      draw(event);
      store.getState().setLaserActive(true);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId === pointerId) draw(event);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      draw(event);
      stop();
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerId === pointerId) stop();
    };

    const onBlur = () => stop();

    const unsubscribe = store.subscribe((state) => {
      if (pointerId !== null && state.tool !== "laser") stop();
    });

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onBlur);
    return () => {
      unsubscribe();
      stop();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onBlur);
    };
  }, [containerRef, store, trails]);
}
