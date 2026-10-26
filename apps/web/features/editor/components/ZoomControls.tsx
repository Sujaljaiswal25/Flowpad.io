"use client";

import { MAX_ZOOM, MIN_ZOOM, stepZoom, zoomAtPoint } from "@repo/common";
import type { MouseEvent } from "react";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import type { Size } from "../hooks/use-container-size";
import styles from "./ZoomControls.module.css";

// Buttons zoom around the center of the canvas container.
export function ZoomControls({ size }: { size: Size }) {
  const store = useEditorStoreApi();
  const scale = useEditorStore((state) => state.viewport.scale);
  const percent = Math.round(scale * 100);

  const zoomTo = (newScale: number) => {
    const { viewport, setViewport } = store.getState();
    setViewport(zoomAtPoint(viewport, { x: size.width / 2, y: size.height / 2 }, newScale));
  };

  return (
    <div className={styles.controls} role="group" aria-label="Zoom" data-ui-overlay="">
      <button
        type="button"
        className={styles.button}
        onMouseDown={keepFocusOffButton}
        onClick={() => zoomTo(stepZoom(scale, -1))}
        disabled={scale <= MIN_ZOOM}
        aria-label="Zoom out"
        title="Zoom out"
      >
        −
      </button>
      <button
        type="button"
        className={`${styles.button} ${styles.label}`}
        onMouseDown={keepFocusOffButton}
        onClick={() => zoomTo(1)}
        aria-label={`Zoom ${percent}%. Reset zoom`}
        title="Reset zoom"
      >
        {percent}%
      </button>
      <button
        type="button"
        className={styles.button}
        onMouseDown={keepFocusOffButton}
        onClick={() => zoomTo(stepZoom(scale, 1))}
        disabled={scale >= MAX_ZOOM}
        aria-label="Zoom in"
        title="Zoom in"
      >
        +
      </button>
    </div>
  );
}

// A mouse click must not leave focus on the button, otherwise Space (pan) would press it
// again. Keyboard users can still Tab to the buttons.
function keepFocusOffButton(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}
