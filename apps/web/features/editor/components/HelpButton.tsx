"use client";

import { IconButton } from "@/shared/ui/IconButton";
import type { HelpOpener } from "../lib/help-focus";
import { shortcutKeysFor } from "../lib/shortcuts";
import styles from "./HelpButton.module.css";

/**
 * Bottom-right "?" button that opens the shortcuts dialog (the same dialog as the ? key and
 * the main menu item). A mouse click opens it without taking focus; a keyboard click (detail
 * 0) tells the caller to return focus here when the dialog closes.
 */
export function HelpButton({ onOpen }: { onOpen(opener: HelpOpener): void }) {
  return (
    <div className={styles.root} data-ui-overlay="">
      <IconButton
        className={styles.button}
        aria-label="Keyboard shortcuts"
        icon={<span className={styles.glyph}>?</span>}
        tooltip
        shortcut={shortcutKeysFor({ type: "help" })}
        keepCanvasFocus
        onClick={(event) => onOpen({ keyboard: event.detail === 0, element: event.currentTarget })}
      />
    </div>
  );
}
