"use client";

import { Redo2, Undo2 } from "lucide-react";
import { IconButton } from "@/shared/ui/IconButton";
import { shortcutKeys } from "../lib/shortcuts";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import styles from "./ZoomControls.module.css";

/**
 * Undo and redo buttons (editors only; the caller hides them for viewers). They call the same
 * store actions as the shortcuts, which ignore them during gestures and history groups.
 */
export function HistoryControls() {
  const store = useEditorStoreApi();
  const canUndo = useEditorStore((state) => state.history.undoStack.length > 0);
  const canRedo = useEditorStore((state) => state.history.redoStack.length > 0);

  return (
    <div className={styles.pill} role="group" aria-label="History" data-ui-overlay="">
      <IconButton
        className={styles.button}
        aria-label="Undo"
        icon={<Undo2 size={18} />}
        tooltip
        shortcut={shortcutKeys("undo")}
        keepCanvasFocus
        disabled={!canUndo}
        onClick={() => store.getState().undo()}
      />
      <IconButton
        className={styles.button}
        aria-label="Redo"
        icon={<Redo2 size={18} />}
        tooltip
        shortcut={shortcutKeys("redo")}
        keepCanvasFocus
        disabled={!canRedo}
        onClick={() => store.getState().redo()}
      />
    </div>
  );
}
