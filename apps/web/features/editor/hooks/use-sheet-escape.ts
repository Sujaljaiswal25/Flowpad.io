"use client";

import { useEffect } from "react";
import { isTypingTarget } from "../lib/shortcuts";
import { useEditorStoreApi } from "../store/editor-store-context";

/**
 * Escape closes the open phone style sheet FIRST and leaves the selection alone; the next
 * Escape clears it as usual. A capture listener on window runs before the shortcut handler
 * (a bubble listener) and stops the event, so shortcut handling is not touched. It stays out
 * of the way of everything that already owns Escape: a text field, an open popover, menu or
 * dialog (they close first) and a canvas gesture (Escape cancels it). Only active while open.
 */
export function useSheetEscape(active: boolean, onClose: () => void): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (isTypingTarget(event.target) || store.getState().isBusy()) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [active, onClose, store]);
}
