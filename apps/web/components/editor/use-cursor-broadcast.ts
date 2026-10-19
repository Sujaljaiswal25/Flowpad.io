"use client";

import { screenToScene, type Point } from "@repo/common";
import { useEffect } from "react";
import type { RefObject } from "react";
import { toContainerPoint } from "../../lib/canvas/pointer";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import { startsOnOverlay } from "./use-draw-tool";

/**
 * Sends this user's pointer to the room (scene coordinates; the adapter throttles it to
 * about 20 per second and does nothing for guests). Pointer moves over the canvas count,
 * also while drawing or dragging (the container holds pointer capture then, even over the
 * toolbar); moves over overlay UI inside the container (the text editor) do not. Leaving
 * the canvas, a window blur and a touch lift send the leave signal. A wheel pan or zoom
 * re-sends the last pointer position, since the scene moved under a still pointer.
 */
export function useCursorBroadcast(containerRef: RefObject<HTMLDivElement | null>) {
  const store = useEditorStoreApi();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let pointer: Point | null = null;

    const send = () => {
      if (!pointer) return;
      const { viewport, sendCursor } = store.getState();
      sendCursor(screenToScene(pointer, viewport));
    };
    const leave = () => {
      if (pointer === null) return;
      pointer = null;
      store.getState().sendCursor(null);
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!container.hasPointerCapture(event.pointerId) && startsOnOverlay(event.target)) return;
      pointer = toContainerPoint(event, container.getBoundingClientRect());
      send();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType === "touch") leave();
    };

    container.addEventListener("pointermove", onPointerMove, { passive: true });
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointerleave", leave);
    container.addEventListener("pointercancel", leave);
    window.addEventListener("blur", leave);
    const unsubscribe = store.subscribe((state, prev) => {
      if (state.viewport !== prev.viewport) send();
    });
    return () => {
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointerleave", leave);
      container.removeEventListener("pointercancel", leave);
      window.removeEventListener("blur", leave);
      unsubscribe();
      leave();
    };
  }, [containerRef, store]);
}
