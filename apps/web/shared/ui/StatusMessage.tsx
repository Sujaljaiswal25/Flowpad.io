"use client";

import { useEffect } from "react";
import type { MouseEvent } from "react";
import styles from "./StatusMessage.module.css";

export interface Status {
  text: string;
  error: boolean;
}

/** Success messages hide after this; errors stay longer (or until dismissed). */
const SUCCESS_MS = 2500;
const ERROR_MS = 6000;

/**
 * A short message at the bottom of the screen (e.g. "Copied"). The role="status" region is always
 * in the DOM, outside the menu, so it is announced and stays visible after the menu closes.
 */
export function StatusMessage({ status, onDismiss }: { status: Status | null; onDismiss(): void }) {
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(onDismiss, status.error ? ERROR_MS : SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [status, onDismiss]);

  return (
    <div className={styles.region} role="status" aria-live="polite" data-ui-overlay="">
      {status && (
        <div className={status.error ? `${styles.message} ${styles.error}` : styles.message}>
          <span>{status.text}</span>
          {status.error && (
            <button
              type="button"
              className={styles.dismiss}
              onMouseDown={noFocus}
              onClick={onDismiss}
              aria-label="Dismiss"
            >
              ×
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function noFocus(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}
