"use client";

import { useEffect } from "react";
import type { RefObject } from "react";
import { UI_OVERLAY_ATTRIBUTE } from "./use-draw-tool";

/**
 * A press on the canvas takes focus back from an overlay control outside it (e.g. the menu
 * button, which gets focus when a dialog closes). The tools preventDefault their pointerdown,
 * which also stops the browser from moving focus, and copy, cut and paste are ignored while an
 * overlay control has focus, so without this Ctrl/Cmd+C/V would stay dead until the user
 * clicked somewhere else. Controls inside the canvas container (the text editor) keep focus.
 */
export function useCanvasFocus(containerRef: RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onPointerDown = () => {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        !container.contains(active) &&
        active.closest(`[${UI_OVERLAY_ATTRIBUTE}]`)
      ) {
        active.blur();
      }
    };
    container.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () => container.removeEventListener("pointerdown", onPointerDown, { capture: true });
  }, [containerRef]);
}
