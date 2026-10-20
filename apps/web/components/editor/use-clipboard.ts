"use client";

import { useEffect, useState } from "react";
import {
  ClipboardMemory,
  PASTE_OFFSET_PX,
  parseClipboard,
  serializeClipboard,
} from "../../lib/canvas/clipboard";
import { isModalOpen, isTypingTarget } from "../../lib/canvas/shortcuts";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import { UI_OVERLAY_ATTRIBUTE } from "./use-draw-tool";

/**
 * Copy, cut and paste through the browser's native clipboard events (keyboard and the Edit
 * menu, no permission prompts). The system clipboard is preferred; the in-memory copy is
 * only used when the event has no clipboardData. Foreign text is ignored, and so is any event
 * while a text field or a UI overlay control has focus. preventDefault only when acting.
 */
export function useClipboard(): void {
  const store = useEditorStoreApi();
  const [memory] = useState(() => new ClipboardMemory());

  useEffect(() => {
    const ignore = (event: ClipboardEvent) => {
      const active = document.activeElement;
      return (
        isModalOpen() ||
        isTypingTarget(event.target) ||
        isTypingTarget(active) ||
        (active instanceof Element && active.closest(`[${UI_OVERLAY_ATTRIBUTE}]`) !== null)
      );
    };

    const copy = (event: ClipboardEvent): boolean => {
      const elements = store.getState().copySelection();
      if (elements.length === 0) return false;
      const text = serializeClipboard(elements);
      event.clipboardData?.setData("text/plain", text);
      memory.remember(text);
      event.preventDefault();
      return true;
    };

    const onCopy = (event: ClipboardEvent) => {
      if (!ignore(event)) copy(event);
    };

    /**
     * A viewer cannot cut or paste (the Edit menu; the keys are stopped in useShortcuts).
     * preventDefault without setData leaves the clipboard untouched.
     */
    const refuseViewer = (event: ClipboardEvent): boolean => {
      if (store.getState().canEdit) return false;
      event.preventDefault();
      store.getState().noteReadOnly();
      return true;
    };

    const onCut = (event: ClipboardEvent) => {
      if (ignore(event) || refuseViewer(event) || store.getState().move) return;
      if (copy(event)) store.getState().deleteSelected();
    };

    const onPaste = (event: ClipboardEvent) => {
      if (ignore(event) || refuseViewer(event)) return;
      const text = event.clipboardData ? event.clipboardData.getData("text/plain") : memory.text;
      if (!text) return;
      const elements = parseClipboard(text);
      if (!elements) return; // Foreign text, over 5 MB, unknown version: not ours.
      const step = (PASTE_OFFSET_PX * memory.nextPasteStep(text)) / store.getState().viewport.scale;
      if (store.getState().pasteIntoScene(elements, { x: step, y: step })) event.preventDefault();
    };

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
    };
  }, [store, memory]);
}
