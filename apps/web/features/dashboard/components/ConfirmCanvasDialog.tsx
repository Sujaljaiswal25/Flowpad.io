"use client";

import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "@/shared/ui/Button";
import { Modal } from "@/shared/ui/Modal";
import modalStyles from "@/shared/ui/Modal.module.css";
import styles from "./Dashboard.module.css";

interface ConfirmCanvasDialogProps {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel: string;
  onClose(): void;
  /** Resolves to an error message, or null once done (the parent closes the dialog). */
  onConfirm(): Promise<string | null>;
}

/**
 * A danger confirmation for a canvas (delete, leave). Focus starts on Cancel; it waits for
 * the server, and a failure keeps the dialog open with the error.
 */
export function ConfirmCanvasDialog({
  title,
  children,
  confirmLabel,
  busyLabel,
  onClose,
  onConfirm,
}: ConfirmCanvasDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    if (!busy) onClose();
  };

  const confirm = async () => {
    if (busy) return;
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
        title={title}
        onClose={close}
        busy={busy}
        initialFocusRef={cancelRef}
        focusKey={busy}
        footer={
          <>
            <Button ref={cancelRef} variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void confirm()}>
              {busy ? busyLabel : confirmLabel}
            </Button>
          </>
        }
      >
        <div className={styles.dialogText}>{children}</div>
        {error && (
          <p className={modalStyles.error} role="alert">
            {error}
          </p>
        )}
      </Modal>
    </div>
  );
}
