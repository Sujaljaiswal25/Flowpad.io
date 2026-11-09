"use client";

import { LEAVE_CONFIRM_TEXT } from "@/features/collaboration/lib/members";
import { ConfirmCanvasDialog } from "./ConfirmCanvasDialog";
import styles from "./Dashboard.module.css";

interface LeaveCanvasDialogProps {
  title: string;
  onClose(): void;
  /** Resolves to an error message, or null once left (the parent closes the dialog). */
  onConfirm(): Promise<string | null>;
}

/** Confirms leaving a canvas shared with me (the same text as the editor's Leave). */
export function LeaveCanvasDialog({ title, onClose, onConfirm }: LeaveCanvasDialogProps) {
  return (
    <ConfirmCanvasDialog
      title="Leave canvas?"
      confirmLabel="Leave canvas"
      busyLabel="Leaving…"
      onClose={onClose}
      onConfirm={onConfirm}
    >
      <p className={styles.dialogName}>&ldquo;{title}&rdquo;</p>
      <p>{LEAVE_CONFIRM_TEXT}</p>
    </ConfirmCanvasDialog>
  );
}
