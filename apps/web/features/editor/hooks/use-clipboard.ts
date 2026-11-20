"use client";

import { useEffect } from "react";
import { clipboardMemoryFor } from "../lib/clipboard-actions";
import { createNativeClipboardHandlers } from "../lib/native-clipboard";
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
 *
 * The handlers are in lib/native-clipboard.ts and what they do in lib/clipboard-actions.ts
 * (shared with the canvas context menu, which uses the async Clipboard API instead).
 */
export function useClipboard(): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const ignore = (event: ClipboardEvent | { target: EventTarget | null }) => {
      const active = document.activeElement;
      return (
        isModalOpen() ||
        isTypingTarget(event.target) ||
        isTypingTarget(active) ||
        (active instanceof Element && active.closest(`[${UI_OVERLAY_ATTRIBUTE}]`) !== null)
      );
    };
    const { onCopy, onCut, onPaste } = createNativeClipboardHandlers({
      store,
      memory: clipboardMemoryFor(store),
      ignore,
    });

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCut);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCut);
      document.removeEventListener("paste", onPaste);
    };
  }, [store]);
}
