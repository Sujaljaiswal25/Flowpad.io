"use client";

import { useEffect, useState } from "react";
import {
  COPY_TOO_LARGE,
  ClipboardMemory,
  PASTE_OFFSET_PX,
  clipboardTooLarge,
  parseClipboard,
  serializeClipboard,
} from "../lib/clipboard";
import { insertImageFiles } from "../lib/images/insert-image-files";
import { filesFrom } from "../lib/images/insert-images";
import { isModalOpen, isTypingTarget } from "../lib/shortcuts";
import { useEditorStoreApi } from "../store/editor-store-context";
import { UI_OVERLAY_ATTRIBUTE } from "./use-draw-tool";

/**
 * Copy, cut and paste through the browser's native clipboard events (keyboard and the Edit
 * menu, no permission prompts). The system clipboard is preferred; the in-memory copy is
 * only used when the event has no clipboardData. Our own JSON wins; otherwise image files
 * on the clipboard are inserted at the view center (insertImageFiles, one commit). Other
 * foreign content is ignored, and so is any event while a text field or a UI overlay control
 * has focus. preventDefault only when acting. A selection whose JSON would be over 5 MB is
 * not copied (paste would ignore it) and says so; a cut then deletes nothing.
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
      if (clipboardTooLarge(text)) {
        store.getState().showNotice(COPY_TOO_LARGE);
        return false;
      }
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
      // Foreign text, over 5 MB, unknown version: not ours.
      const elements = text ? parseClipboard(text) : null;
      if (text && elements) {
        const scale = store.getState().viewport.scale;
        const step = (PASTE_OFFSET_PX * memory.nextPasteStep(text)) / scale;
        if (store.getState().pasteIntoScene(elements, { x: step, y: step })) event.preventDefault();
        return;
      }
      const files = filesFrom(event.clipboardData);
      if (files.length === 0) return;
      event.preventDefault();
      void insertImageFiles(store, files, null).then((message) => {
        if (message) store.getState().showNotice(message);
      });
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
