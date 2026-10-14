"use client";

import { useEffect, useState } from "react";
import { isPanKey, isTypingTarget, shortcutTool } from "../../lib/canvas/shortcuts";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";

/** Tool shortcuts (H, V) and Space-to-pan. Returns whether Space is held. */
export function useShortcuts(): { spaceHeld: boolean } {
  const store = useEditorStoreApi();
  const [spaceHeld, setSpaceHeld] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      if (isPanKey(event)) {
        // Stops page scrolling and keeps a focused button from being pressed.
        event.preventDefault();
        setSpaceHeld(true);
        return;
      }
      if (event.repeat) return;
      const tool = shortcutTool(event);
      if (tool) {
        event.preventDefault();
        store.getState().setTool(tool);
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
