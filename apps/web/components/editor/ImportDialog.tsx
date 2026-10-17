"use client";

import type { CanvasElement } from "@repo/common";
import { useRef } from "react";
import { selectHasContent } from "../../lib/canvas/scene-selectors";
import { useEditorStore } from "../../lib/store/editor-store-context";
import { Modal } from "./Modal";
import styles from "./Modal.module.css";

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

/** JSON import: "Loading...", a friendly error, or the Replace / Add choice (focus on Add). */
export function ImportDialog({ state, onReplace, onAdd, onClose }: ImportDialogProps) {
  const addRef = useRef<HTMLButtonElement>(null);
  const hasContent = useEditorStore(selectHasContent);
  const loading = state.status === "loading";
  const empty = state.status === "ready" && state.elements.length === 0;

  return (
    <Modal
      title="Open file"
      onClose={onClose}
      initialFocusRef={addRef}
      focusKey={state.status}
      busy={loading}
    >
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
              {hasContent && <span className={styles.hint}>Undo restores the current drawing</span>}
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
    </Modal>
  );
}

function count(n: number, noun: string): string {
  return `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
}
