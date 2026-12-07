"use client";

import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { IconButton } from "./IconButton";
import { cx } from "./lib/overlay";
import { sharedToastQueue, toastDuration } from "./lib/toast-queue";
import type { Toast } from "./lib/toast-queue";
import styles from "./ToastViewport.module.css";

/** The fade-out of a toast nothing replaces (the CSS animation has the same length). */
const LEAVE_MS = 150;
const ICONS = { success: CircleCheck, info: Info, error: CircleAlert } as const;
const noToast = () => null;

function ToastBody({ toast, onDismiss }: { toast: Toast; onDismiss?: () => void }) {
  const Icon = ICONS[toast.tone];
  return (
    <div
      className={cx(styles.toast, styles[toast.tone], !onDismiss && styles.leaving)}
      data-ui-overlay=""
    >
      <Icon className={styles.icon} size={16} aria-hidden="true" />
      <span className={styles.text}>{toast.text}</span>
      {onDismiss && toast.tone === "error" && (
        <IconButton
          aria-label="Dismiss"
          icon={<X size={14} />}
          size="sm"
          keepCanvasFocus
          className={styles.dismiss}
          onClick={onDismiss}
        />
      )}
    </div>
  );
}

/**
 * The app's one toast area (U8), in the root layout: bottom center, above the editor's phone
 * toolbar (--toast-bottom, set while the editor is shown). It shows the first toast of the
 * shared queue and runs its timer. The polite role="status" region is always in the DOM, so
 * a toast is announced; a toast that times out with nothing after it fades out outside that
 * region (aria-hidden), so it is never announced twice. The area itself takes no pointer
 * events; toasts do, and carry data-ui-overlay so a press never starts a canvas gesture.
 */
export function ToastViewport() {
  const queue = sharedToastQueue();
  const current = useSyncExternalStore(queue.subscribe, queue.current, noToast);
  const [previous, setPrevious] = useState<Toast | null>(current);
  const [leaving, setLeaving] = useState<Toast | null>(null);
  if (previous !== current) {
    // Adjusted during render (no effect): only a toast that leaves an empty area fades out.
    setPrevious(current);
    setLeaving(previous && !current ? previous : null);
  }

  useEffect(() => {
    if (!current) return;
    const timer = setTimeout(() => queue.dismiss(current.id), toastDuration(current));
    return () => clearTimeout(timer);
  }, [current, queue]);

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(null), LEAVE_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  return (
    <div className={styles.viewport} data-ui-overlay="">
      <div className={styles.slot} role="status" aria-live="polite">
        {current && (
          <ToastBody key={current.id} toast={current} onDismiss={() => queue.dismiss(current.id)} />
        )}
      </div>
      {leaving && (
        <div className={styles.slot} aria-hidden="true">
          <ToastBody toast={leaving} />
        </div>
      )}
    </div>
  );
}
