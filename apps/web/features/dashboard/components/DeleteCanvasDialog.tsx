"use client";

import { useRef, useState } from "react";
import { Modal } from "@/shared/ui/Modal";
import modalStyles from "@/shared/ui/Modal.module.css";
import styles from "./Dashboard.module.css";

interface DeleteCanvasDialogProps {
  title: string;
  onClose(): void;
  /** Resolves to an error message, or null once deleted (the parent closes the dialog). */
  onConfirm(): Promise<string | null>;
}

/** Confirms a hard delete. Waits for the server; a failure keeps the dialog open. */
export function DeleteCanvasDialog({ title, onClose, onConfirm }: DeleteCanvasDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    if (!busy) onClose();
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const failure = await onConfirm();
    if (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    // Modal's backdrop fills its positioned parent; this one is the viewport.
    <div className={styles.dialogLayer}>
      <Modal
        title="Delete canvas?"
        onClose={close}
        busy={busy}
        initialFocusRef={cancelRef}
        focusKey={busy}
        footer={
          <>
            <button
              ref={cancelRef}
              type="button"
              className={modalStyles.button}
              disabled={busy}
              onClick={close}
            >
              Cancel
            </button>
            <button
              type="button"
              className={`${modalStyles.button} ${styles.dangerButton}`}
              disabled={busy}
              onClick={confirm}
            >
              {busy ? "Deleting…" : "Delete permanently"}
            </button>
          </>
        }
      >
        <p className={modalStyles.text}>
          &ldquo;{title}&rdquo; will be deleted permanently, for you and everyone it is shared with.
          This cannot be undone.
        </p>
        {error && (
          <p className={modalStyles.error} role="alert">
            {error}
          </p>
        )}
      </Modal>
    </div>
  );
}
