"use client";

import { MAX_ZOOM, MIN_ZOOM, stepZoom, zoomAtPoint } from "@repo/common";
import { Minus, Plus } from "lucide-react";
import { IconButton } from "@/shared/ui/IconButton";
import { Tooltip } from "@/shared/ui/Tooltip";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import type { Size } from "../hooks/use-container-size";
import { HistoryControls } from "./HistoryControls";
import styles from "./ZoomControls.module.css";

/**
 * Bottom-left cluster: the zoom pill (buttons zoom around the center of the canvas
 * container) and, for editors only, undo and redo.
 */
export function ZoomControls({ size }: { size: Size }) {
  const store = useEditorStoreApi();
  const scale = useEditorStore((state) => state.viewport.scale);
  const canEdit = useEditorStore((state) => state.canEdit);
  const percent = Math.round(scale * 100);

  const zoomTo = (newScale: number) => {
    const { viewport, setViewport } = store.getState();
    setViewport(zoomAtPoint(viewport, { x: size.width / 2, y: size.height / 2 }, newScale));
  };

  return (
    <div className={styles.cluster}>
      <div className={styles.pill} role="group" aria-label="Zoom" data-ui-overlay="">
        <IconButton
          className={styles.button}
          aria-label="Zoom out"
          icon={<Minus size={18} />}
          tooltip
          keepCanvasFocus
          disabled={scale <= MIN_ZOOM}
          onClick={() => zoomTo(stepZoom(scale, -1))}
        />
        <Tooltip content="Reset zoom" keepCanvasFocus>
          <button
            type="button"
            className={styles.percent}
            aria-label={`Zoom ${percent}%. Reset zoom`}
            onClick={() => zoomTo(1)}
          >
            {percent}%
          </button>
        </Tooltip>
        <IconButton
          className={styles.button}
          aria-label="Zoom in"
          icon={<Plus size={18} />}
          tooltip
          keepCanvasFocus
          disabled={scale >= MAX_ZOOM}
          onClick={() => zoomTo(stepZoom(scale, 1))}
        />
      </div>
      {canEdit && <HistoryControls />}
    </div>
  );
}
