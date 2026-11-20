"use client";

import { Lock, LockOpen } from "lucide-react";
import { useEffect, useRef } from "react";
import { IconButton } from "@/shared/ui/IconButton";
import { SHORTCUTS, shortcutKeys, toolShortcut } from "../lib/shortcuts";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import { toolbarTools } from "../lib/read-only-ui";
import { scrollLeftToReveal } from "../lib/toolbar-scroll";
import { ToolIcon } from "./ToolIcon";
import styles from "./Toolbar.module.css";

const LOCK_LABEL =
  SHORTCUTS.find((s) => s.action.type === "toggleLock")?.label ?? "Keep the tool active";

/**
 * Tool picker (a pill: top center, at the bottom under 768 px, scrolling sideways when it does
 * not fit). Click selects a tool and clears the lock; double-click (or Q,
 * or the lock toggle) locks it so it stays active after drawing.
 */
export function Toolbar() {
  const store = useEditorStoreApi();
  const tool = useEditorStore((state) => state.tool);
  const locked = useEditorStore((state) => state.toolLocked);
  const canEdit = useEditorStore((state) => state.canEdit);
  // A viewer gets only select and hand: the others are not rendered (not focusable).
  const tools = toolbarTools(canEdit);
  const barRef = useRef<HTMLDivElement>(null);

  // The phone toolbar scrolls sideways: bring the active tool into view when it changes
  // (a shortcut, Q, Escape), without animation. A no-op when everything fits.
  useEffect(() => {
    const bar = barRef.current;
    const active = bar?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (bar && active) bar.scrollLeft = scrollLeftToReveal(bar, active);
  }, [tool]);

  return (
    <div
      ref={barRef}
      className={styles.toolbar}
      role="toolbar"
      aria-label="Tools"
      data-ui-overlay=""
    >
      {tools.map((item) => {
        const shortcut = toolShortcut(item);
        return (
          <IconButton
            key={item}
            className={styles.button}
            data-tool={item}
            aria-label={shortcut?.label ?? item}
            pressed={item === tool}
            tooltip
            tooltipPlacement="bottom"
            shortcut={shortcut ? [shortcut.display] : undefined}
            keepCanvasFocus
            onClick={() => store.getState().selectTool(item)}
            onDoubleClick={() => store.getState().lockTool(item)}
            icon={
              <>
                <ToolIcon tool={item} />
                {shortcut && <span className={styles.key}>{shortcut.display}</span>}
              </>
            }
          />
        );
      })}
      {canEdit && (
        <>
          <span className={styles.divider} aria-hidden="true" />
          <IconButton
            className={styles.button}
            aria-label={LOCK_LABEL}
            pressed={locked}
            tooltip
            tooltipPlacement="bottom"
            shortcut={shortcutKeys("toggleLock")}
            keepCanvasFocus
            onClick={() => store.getState().toggleToolLock()}
            // The icon changes with the state, so it never relies on color alone.
            icon={locked ? <Lock size={18} /> : <LockOpen size={18} />}
          />
        </>
      )}
    </div>
  );
}
