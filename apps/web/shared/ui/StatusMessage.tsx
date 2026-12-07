"use client";

import { useEffect, useId } from "react";
import { sharedToastQueue } from "./lib/toast-queue";
import type { ToastTone } from "./lib/toast-queue";

export interface Status {
  text: string;
  error: boolean;
  /** A neutral notice: neither a success nor an error (conflicts, "View only"). */
  info?: boolean;
}

export const statusTone = (status: Status): ToastTone =>
  status.error ? "error" : status.info ? "info" : "success";

/**
 * Shows `status` as a toast (e.g. "Copied"). It renders nothing itself: every instance feeds
 * the one shared queue (shared/ui/lib/toast-queue.ts), and the one ToastViewport in the root
 * layout shows it, so two messages never overlap and there is one live region. A message
 * waits until the one before it is gone; its timer (success and info 2.5 s, error 6 s)
 * starts when it shows. `onDismiss` is called once the toast is gone (time up, Dismiss, or
 * dropped from a full queue). Same API as before U8.
 */
export function StatusMessage({ status, onDismiss }: { status: Status | null; onDismiss(): void }) {
  const source = useId();
  const queue = sharedToastQueue();

  useEffect(() => {
    if (status) queue.push({ source, text: status.text, tone: statusTone(status) });
    else queue.dismissSource(source);
  }, [status, source, queue]);
  useEffect(() => () => queue.dismissSource(source), [source, queue]);

  // The viewport hid it: tell the owner, so the same message can be shown again later.
  useEffect(() => {
    if (!status) return;
    return queue.subscribe(() => {
      if (!queue.hasSource(source)) onDismiss();
    });
  }, [status, source, queue, onDismiss]);

  return null;
}
