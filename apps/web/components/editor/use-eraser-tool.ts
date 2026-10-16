"use client";

import { screenToScene } from "@repo/common";
import type { Point } from "@repo/common";
import { useEffect } from "react";
import type { RefObject } from "react";
import { toContainerPoint } from "../../lib/canvas/pointer";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import { startsOnOverlay } from "./use-draw-tool";

const PRIMARY_BUTTON = 0;

/**
 * Pointer handling for the eraser (LLD 8.5 item 6): dragging marks what the pointer passes
 * over (drawn faded), pointerup erases it in one commit. Escape (resetTool), pointercancel and
 * window blur erase nothing. Panning stops the event first, so a pan never erases.
 */
export function useEraserTool(containerRef: RefObject<HTMLElement | null>): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let pointerId: number | null = null;

    const scenePoint = (event: { clientX: number; clientY: number }): Point =>
      screenToScene(
        toContainerPoint(event, container.getBoundingClientRect()),
        store.getState().viewport,
      );

    const release = () => {
      if (pointerId !== null && container.hasPointerCapture(pointerId)) {
        container.releasePointerCapture(pointerId);
      }
      pointerId = null;
    };

    const stop = (cancel: boolean) => {
      if (pointerId === null) return;
      release();
      const state = store.getState();
      if (cancel) state.cancelErase();
      else state.endErase();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== PRIMARY_BUTTON || pointerId !== null) return;
      if (startsOnOverlay(event.target)) return;
      if (store.getState().tool !== "eraser") return;
      event.preventDefault();
      store.getState().beginErase(scenePoint(event));
      if (!store.getState().erase) return;
      pointerId = event.pointerId;
      container.setPointerCapture(event.pointerId);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      store.getState().eraseTo(scenePoint(event));
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      store.getState().eraseTo(scenePoint(event));
      stop(false);
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerId === pointerId) stop(true);
    };

    const onBlur = () => stop(true);

    // Escape is handled by the shortcut hook (resetTool clears the erase); drop our pointer
    // state when the erase disappears for any reason other than pointerup.
    const unsubscribe = store.subscribe((state) => {
      if (pointerId !== null && !state.erase) release();
    });

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onBlur);
    return () => {
      unsubscribe();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onBlur);
    };
  }, [containerRef, store]);
}
