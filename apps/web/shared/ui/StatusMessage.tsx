"use client";

import { CircleAlert, CircleCheck, X } from "lucide-react";
import { useEffect, useId, useSyncExternalStore } from "react";
import { sharedToastQueue, toastDuration } from "./lib/toast-queue";
import { IconButton } from "./IconButton";
import styles from "./StatusMessage.module.css";

export interface Status {
  text: string;
  error: boolean;
}

const noToast = () => null;

/**
 * A toast at the bottom of the screen (e.g. "Copied"). Every instance feeds the one shared
 * queue (shared/ui/lib/toast-queue.ts), so two messages never overlap: a message waits
 * until the one before it is gone, and its timer (success 2.5 s, error 6 s) starts when it
 * shows. Errors can be dismissed. The role="status" region is always in the DOM, outside
 * any menu, so it is announced and stays after the menu closes. Same API as before.
 */
export function StatusMessage({ status, onDismiss }: { status: Status | null; onDismiss(): void }) {
  const source = useId();
  const queue = sharedToastQueue();

  useEffect(() => {
    if (status) queue.push({ source, text: status.text, error: status.error });
    else queue.dismissSource(source);
  }, [status, source, queue]);
  useEffect(() => () => queue.dismissSource(source), [source, queue]);

  const current = useSyncExternalStore(queue.subscribe, queue.current, noToast);
  const mine = current?.source === source ? current : null;

  useEffect(() => {
    if (!mine) return;
    const timer = setTimeout(() => {
      queue.dismiss(mine.id);
      onDismiss();
    }, toastDuration(mine));
    return () => clearTimeout(timer);
  }, [mine, onDismiss, queue]);

  const dismiss = () => {
    if (mine) queue.dismiss(mine.id);
    onDismiss();
  };

  return (
    <div className={styles.region} role="status" aria-live="polite" data-ui-overlay="">
      {mine && (
        <div className={mine.error ? `${styles.message} ${styles.error}` : styles.message}>
          {mine.error ? (
            <CircleAlert className={styles.icon} size={16} aria-hidden="true" />
          ) : (
            <CircleCheck className={styles.icon} size={16} aria-hidden="true" />
          )}
          <span className={styles.text}>{mine.text}</span>
          {mine.error && (
            <IconButton
              aria-label="Dismiss"
              icon={<X size={14} />}
              size="sm"
              keepCanvasFocus
              className={styles.dismiss}
              onClick={dismiss}
            />
          )}
        </div>
      )}
    </div>
  );
}
