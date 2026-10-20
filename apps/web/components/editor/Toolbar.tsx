"use client";

import type { MouseEvent } from "react";
import { toolShortcut } from "../../lib/canvas/shortcuts";
import { useEditorStore, useEditorStoreApi } from "../../lib/store/editor-store-context";
import { toolbarTools } from "../../lib/canvas/read-only-ui";
import { ToolIcon } from "./ToolIcon";
import styles from "./Toolbar.module.css";

/**
 * Tool picker (top-center). Click selects a tool and clears the lock; double-click (or Q)
 * locks it so it stays active after drawing.
 */
export function Toolbar() {
  const store = useEditorStoreApi();
  const tool = useEditorStore((state) => state.tool);
  const locked = useEditorStore((state) => state.toolLocked);
  // A viewer gets only select and hand: the others are not rendered (not focusable).
  const tools = toolbarTools(useEditorStore((state) => state.canEdit));

  return (
    <div className={styles.toolbar} role="toolbar" aria-label="Tools" data-ui-overlay="">
      {tools.map((item) => {
        const shortcut = toolShortcut(item);
        const active = item === tool;
        const label = shortcut ? `${shortcut.label} — ${shortcut.display}` : item;
        return (
          <button
            key={item}
            type="button"
            className={styles.button}
            data-tool={item}
            aria-pressed={active}
            aria-label={shortcut?.label ?? item}
            title={`${label} (double-click to keep active)`}
            onMouseDown={keepFocusOffButton}
            onClick={() => store.getState().selectTool(item)}
            onDoubleClick={() => store.getState().lockTool(item)}
          >
            <ToolIcon tool={item} />
            {shortcut && <span className={styles.key}>{shortcut.display}</span>}
            {active && locked && (
              <span className={styles.lock} aria-label="locked" title="Tool locked (Q)">
                🔒
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// A mouse click must not leave focus on the button, otherwise Space (pan) would press it.
function keepFocusOffButton(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}
