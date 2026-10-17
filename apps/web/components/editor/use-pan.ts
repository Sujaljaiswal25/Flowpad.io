"use client";

import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { createFrameCoalescer } from "../../lib/canvas/frame-coalescer";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";

const PRIMARY_BUTTON = 0;
const MIDDLE_BUTTON = 1;

/**
 * Drag-to-pan with Space + left button, the middle button, or the hand tool. Listens in the
 * capture phase and stops the event, so tools inside the Konva stage never see a pan.
 */
export function usePan(
  containerRef: RefObject<HTMLElement | null>,
  spaceHeld: boolean,
): { panning: boolean } {
  const store = useEditorStoreApi();
  const [panning, setPanning] = useState(false);
  const spaceHeldRef = useRef(spaceHeld);

  useEffect(() => {
    spaceHeldRef.current = spaceHeld;
  }, [spaceHeld]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let drag: { pointerId: number; lastX: number; lastY: number } | null = null;
    // Deltas are summed and applied at most once per animation frame (LLD 8.8).
    const panBy = createFrameCoalescer<{ dx: number; dy: number }>(
      ({ dx, dy }) => {
        const { viewport, setViewport } = store.getState();
        setViewport({ ...viewport, x: viewport.x + dx, y: viewport.y + dy });
      },
      (a, b) => ({ dx: a.dx + b.dx, dy: a.dy + b.dy }),
    );

    const onPointerDown = (event: PointerEvent) => {
      const handTool = store.getState().tool === "hand";
      const startsPan =
        event.button === MIDDLE_BUTTON ||
        (event.button === PRIMARY_BUTTON && (spaceHeldRef.current || handTool));
      if (!startsPan || drag) return;
      event.preventDefault();
      event.stopPropagation();
      container.setPointerCapture(event.pointerId);
      drag = { pointerId: event.pointerId, lastX: event.clientX, lastY: event.clientY };
      setPanning(true);
    };

    // Pan deltas are differences between two client positions, so the container offset
    // cancels out.
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      panBy.push({ dx, dy });
    };

    const onPointerEnd = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      panBy.flush();
      if (container.hasPointerCapture(event.pointerId)) {
        container.releasePointerCapture(event.pointerId);
      }
      drag = null;
      setPanning(false);
    };

    // Stops the browser's middle-click autoscroll.
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === MIDDLE_BUTTON) event.preventDefault();
    };

    container.addEventListener("pointerdown", onPointerDown, { capture: true });
    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerup", onPointerEnd);
    container.addEventListener("pointercancel", onPointerEnd);
    container.addEventListener("mousedown", onMouseDown);
    return () => {
      panBy.cancel();
      container.removeEventListener("pointerdown", onPointerDown, { capture: true });
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerup", onPointerEnd);
      container.removeEventListener("pointercancel", onPointerEnd);
      container.removeEventListener("mousedown", onMouseDown);
    };
  }, [containerRef, store]);

  return { panning };
}
