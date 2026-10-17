"use client";

import type { CanvasElement } from "@repo/common";
import { useEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import { useEditorStore } from "../../lib/store/editor-store-context";
import styles from "./ImportDialog.module.css";

export type ImportState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; elements: CanvasElement[]; dropped: number; message?: string };

interface ImportDialogProps {
  state: ImportState;
  onReplace(): void;
  onAdd(): void;
  onClose(): void;
}

const FOCUSABLE = "button:not(:disabled)";

/**
 * JSON import: "Loading...", a friendly error, or the Replace / Add choice. Modal: focus is
 * trapped inside and starts on "Add to canvas"; keys never reach the canvas shortcuts.
 */
export function ImportDialog({ state, onReplace, onAdd, onClose }: ImportDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const hasContent = useEditorStore((s) => {
    for (const el of s.elements.values()) if (!el.isDeleted) return true;
    return false;
  });

  useEffect(() => {
    const target = addRef.current ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    target?.focus();
  }, [state.status]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Canvas shortcuts (tools, Delete, Escape, ...) must not act behind the dialog.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  const loading = state.status === "loading";
  const empty = state.status === "ready" && state.elements.length === 0;

  return (
    <div className={styles.backdrop} data-ui-overlay="">
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-dialog-title"
        aria-busy={loading}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id="import-dialog-title" className={styles.title}>
          Open file
        </h2>
        {loading && <p className={styles.text}>Loading...</p>}
        {state.status === "error" && (
          <p className={styles.error} role="alert">
            {state.message}
          </p>
        )}
        {state.status === "ready" && (
          <>
            <p className={styles.text}>
              {empty
                ? "The file has no elements to import."
                : `${count(state.elements.length, "element")} ready to import.`}
            </p>
            {state.dropped > 0 && (
              <p className={styles.note}>
                {count(state.dropped, "invalid element")} could not be read and{" "}
                {state.dropped === 1 ? "was" : "were"} skipped.
              </p>
            )}
            {state.message && (
              <p className={styles.error} role="alert">
                {state.message}
              </p>
            )}
          </>
        )}
        <div className={styles.actions}>
          {state.status === "ready" && !empty && (
            <>
              <button type="button" className={styles.button} onClick={onReplace}>
                Replace canvas
                {hasContent && (
                  <span className={styles.hint}>Undo restores the current drawing</span>
                )}
              </button>
              <button
                ref={addRef}
                type="button"
                className={`${styles.button} ${styles.primary}`}
                onClick={onAdd}
              >
                Add to canvas
              </button>
            </>
          )}
          <button type="button" className={styles.button} onClick={onClose}>
            {state.status === "ready" && !empty ? "Cancel" : "Close"}
          </button>
        </div>
      </div>
    </div>
  );
}

function count(n: number, noun: string): string {
  return `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
}
