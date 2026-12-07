"use client";

import { useEffect, useState } from "react";
import {
  isModalOpen,
  isPanKey,
  isTypingTarget,
  shortcutAction,
  shortcutAllowed,
} from "../lib/shortcuts";
import { useEditorStoreApi } from "../store/editor-store-context";

/**
 * Keyboard shortcuts from lib/canvas/shortcuts.ts, plus Space-to-pan. Returns whether Space
 * is held. While a draft is drawn or the eraser is dragged only Escape works (it cancels
 * them; nothing is erased). Delete and Backspace are ignored while typing (isTypingTarget)
 * and during a move. A viewer only gets the shortcuts shortcutAllowed keeps.
 */
export function useShortcuts(): { spaceHeld: boolean } {
  const store = useEditorStoreApi();
  const [spaceHeld, setSpaceHeld] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target) || isModalOpen()) return;
      if (isPanKey(event)) {
        // Stops page scrolling and keeps a focused button from being pressed.
        event.preventDefault();
        setSpaceHeld(true);
        return;
      }
      const action = shortcutAction(event);
      if (!action || action.type === "pan") return;
      const state = store.getState();
      // A viewer's editing shortcut does nothing but show the "View only" hint (throttled).
      // Cut and paste are stopped here, so no clipboard event fires at all.
      if (!shortcutAllowed(action, state.canEdit)) {
        if (action.type === "clipboard") event.preventDefault();
        if (!event.repeat) state.noteReadOnly();
        return;
      }
      if (action.type === "escape") {
        // During a move Escape only reverts it; otherwise it cancels a draft or selection
        // box, clears the selection and returns to the select tool.
        if (state.move) {
          state.cancelMove();
          return;
        }
        if (state.transform) return; // SelectionTransformer stops and restores it.
        if (state.pointEdit) {
          state.cancelPointEdit();
          return;
        }
        state.resetTool();
        state.clearSelection();
        state.setSelectionBox(null);
        return;
      }
      // Copy, cut and paste are handled by the native clipboard events: never block them.
      // Save and open belong to MainMenu, help to use-help-shortcut.
      if (
        action.type === "clipboard" ||
        action.type === "saveFile" ||
        action.type === "openFile" ||
        action.type === "help"
      )
        return;
      if (
        action.type === "duplicate" ||
        action.type === "order" ||
        action.type === "group" ||
        action.type === "ungroup"
      ) {
        // Ctrl+D (bookmark), Cmd+[ (back) and Ctrl+G (find) keep their browser meaning
        // unless the editor actually did something (a refusal with a notice counts).
        const noticeBefore = state.notice;
        const acted =
          action.type === "duplicate"
            ? state.duplicateSelected()
            : action.type === "order"
              ? state.reorderSelected(action.placement)
              : action.type === "group"
                ? state.groupSelected()
                : state.ungroupSelected();
        if (acted || store.getState().notice !== noticeBefore) event.preventDefault();
        return;
      }
      if (action.type === "undo" || action.type === "redo") {
        // The store ignores them during gestures and history groups; preventDefault only
        // when something was actually undone or redone.
        const acted = action.type === "undo" ? state.undo() : state.redo();
        if (acted) event.preventDefault();
        return;
      }
      if (event.repeat || state.draft || state.erase) return;
      event.preventDefault();
      if (action.type === "delete") {
        if (!state.move) state.deleteSelected();
      } else if (action.type === "tool") {
        state.selectTool(action.tool);
      } else {
        state.toggleToolLock();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      if (!isTypingTarget(event.target)) event.preventDefault();
      setSpaceHeld(false);
    };
    const release = () => setSpaceHeld(false);

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", release);
    };
  }, [store]);

  return { spaceHeld };
}
