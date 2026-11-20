"use client";

import { useEffect } from "react";
import type { HelpOpener } from "../lib/help-focus";
import { isModalOpen, isTypingTarget, shortcutAction } from "../lib/shortcuts";
import { useEditorStoreApi } from "../store/editor-store-context";

/**
 * The "?" key opens the shortcuts dialog (SHORTCUTS entry of type "help"). Shift is not a
 * guard (most layouts need it for "?"); Ctrl, Cmd and Alt are, through shortcutAction. It
 * does nothing while typing, while a modal is open, on key repeat or during a canvas gesture,
 * and calls preventDefault only when it acts.
 */
export function useHelpShortcut(show: (opener: HelpOpener) => void): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || isTypingTarget(event.target) || isModalOpen()) return;
      if (shortcutAction(event)?.type !== "help") return;
      if (store.getState().isBusy()) return;
      event.preventDefault();
      const active = document.activeElement;
      show({ keyboard: true, element: active instanceof HTMLElement ? active : null });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [store, show]);
}
