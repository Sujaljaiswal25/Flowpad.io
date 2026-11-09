"use client";

import { ConfirmCanvasDialog } from "./ConfirmCanvasDialog";
import styles from "./Dashboard.module.css";

interface DeleteCanvasDialogProps {
  title: string;
  onClose(): void;
  /** Resolves to an error message, or null once deleted (the parent closes the dialog). */
  onConfirm(): Promise<string | null>;
}

/** Confirms a hard delete (no trash). Waits for the server; a failure keeps it open. */
export function DeleteCanvasDialog({ title, onClose, onConfirm }: DeleteCanvasDialogProps) {
  return (
    <ConfirmCanvasDialog
      title="Delete canvas?"
      confirmLabel="Delete permanently"
      busyLabel="Deleting…"
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <p className={styles.dialogName}>&ldquo;{title}&rdquo;</p>
      <p>This permanently deletes the canvas for everyone. This cannot be undone.</p>
    </ConfirmCanvasDialog>
  );
}
