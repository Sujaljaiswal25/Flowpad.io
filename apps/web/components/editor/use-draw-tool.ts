"use client";

import { screenToScene } from "@repo/common";
import type { Point } from "@repo/common";
import { useEffect } from "react";
import type { RefObject } from "react";
import { isDrawTool } from "../../lib/canvas/draw-tool";
import { toContainerPoint } from "../../lib/canvas/pointer";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import { isOverHandle } from "./handle-guard";
import type Konva from "konva";

const PRIMARY_BUTTON = 0;

/** Marks UI that floats over the canvas (toolbar, zoom, dev tools); it never starts a draft. */
export const UI_OVERLAY_ATTRIBUTE = "data-ui-overlay";

export function startsOnOverlay(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${UI_OVERLAY_ATTRIBUTE}]`) !== null;
}

/**
 * Pointer handling for the draw tools (LLD 8.5 item 1). Positions are container-relative,
 * converted with screenToScene. Panning listens in the capture phase and stops the event,
 * so a pan never starts a draft.
 */
export function useDrawTool(
  containerRef: RefObject<HTMLElement | null>,
  stageRef: RefObject<Konva.Stage | null>,
): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // bind: false while Ctrl/Cmd is held (an arrow end then never binds to a shape).
    let drawing: { pointerId: number; last: Point; shift: boolean; bind: boolean } | null = null;
    const bindFor = (event: { ctrlKey: boolean; metaKey: boolean }) =>
      !(event.ctrlKey || event.metaKey);

    const scenePoint = (event: { clientX: number; clientY: number }): Point =>
      screenToScene(
        toContainerPoint(event, container.getBoundingClientRect()),
        store.getState().viewport,
      );

    const stop = (cancel: boolean) => {
      if (!drawing) return;
      if (container.hasPointerCapture(drawing.pointerId)) {
        container.releasePointerCapture(drawing.pointerId);
      }
      drawing = null;
      const state = store.getState();
      if (cancel) state.cancelDraft();
      else state.completeDraft();
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== PRIMARY_BUTTON || drawing) return;
      if (startsOnOverlay(event.target)) return;
      if (!isDrawTool(store.getState().tool)) return;
      if (
        isOverHandle(stageRef.current, toContainerPoint(event, container.getBoundingClientRect()))
      )
        return;
      event.preventDefault();
      container.setPointerCapture(event.pointerId);
      const point = scenePoint(event);
      drawing = {
        pointerId: event.pointerId,
        last: point,
        shift: event.shiftKey,
        bind: bindFor(event),
      };
      store.getState().beginDraft(point, { bind: drawing.bind });
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!drawing || event.pointerId !== drawing.pointerId) return;
      drawing.last = scenePoint(event);
      drawing.shift = event.shiftKey;
      drawing.bind = bindFor(event);
      store.getState().moveDraft(drawing.last, drawing.shift, drawing.bind);
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!drawing || event.pointerId !== drawing.pointerId) return;
      store.getState().moveDraft(scenePoint(event), event.shiftKey, bindFor(event));
      stop(false);
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (drawing && event.pointerId === drawing.pointerId) stop(true);
    };

    // Pressing or releasing Shift or Ctrl/Cmd updates the draft without moving the pointer.
    const onShift = (event: KeyboardEvent) => {
      if (!drawing || !["Shift", "Control", "Meta"].includes(event.key)) return;
      drawing.shift = event.shiftKey;
      drawing.bind = bindFor(event);
      store.getState().moveDraft(drawing.last, drawing.shift, drawing.bind);
    };

    const onBlur = () => stop(true);

    // Escape is handled by the shortcut hook (resetTool also clears the draft); drop our
    // pointer state when the draft disappears for any reason other than pointerup.
    const unsubscribe = store.subscribe((state) => {
      if (drawing && !state.draft) {
        if (container.hasPointerCapture(drawing.pointerId)) {
          container.releasePointerCapture(drawing.pointerId);
        }
        drawing = null;
      }
    });

    container.addEventListener("pointerdown", onPointerDown);
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerUp);
    container.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onShift);
    window.addEventListener("keyup", onShift);
    window.addEventListener("blur", onBlur);
    return () => {
      unsubscribe();
      container.removeEventListener("pointerdown", onPointerDown);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onShift);
      window.removeEventListener("keyup", onShift);
      window.removeEventListener("blur", onBlur);
    };
  }, [containerRef, stageRef, store]);
}
