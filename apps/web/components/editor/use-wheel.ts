"use client";

import { useEffect } from "react";
import type { RefObject } from "react";
import { toContainerPoint } from "../../lib/canvas/pointer";
import { wheelToViewport } from "../../lib/canvas/wheel";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";

/** Wheel pans; Ctrl/Cmd + wheel (and trackpad pinch) zooms around the pointer. */
export function useWheel(containerRef: RefObject<HTMLElement | null>): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onWheel = (event: WheelEvent) => {
      // Non-passive so the browser does not scroll or zoom the page.
      event.preventDefault();
      const pointer = toContainerPoint(event, container.getBoundingClientRect());
      const { viewport, setViewport } = store.getState();
      setViewport(wheelToViewport(viewport, event, pointer));
    };
    container.addEventListener("wheel", onWheel, { passive: false });
    return () => container.removeEventListener("wheel", onWheel);
  }, [containerRef, store]);
}
