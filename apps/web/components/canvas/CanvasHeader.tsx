"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { SyncStatus } from "../../lib/sync/sync-adapter";
import { createDelayedStatus, STATUS_LABELS } from "../../lib/sync/status-label";
import type { WsAdapter } from "../../lib/sync/ws-adapter";
import styles from "./CanvasHeader.module.css";
import { PresenceList } from "./PresenceList";
import { ShareDialog } from "./ShareDialog";

interface CanvasHeaderProps {
  canvasId: string;
  title: string;
  adapter: WsAdapter;
  /** Shows the Share button (OWNER). UX only: the server checks the role again. */
  canShare: boolean;
}

/**
 * Back to the dashboard, the canvas title, the save status (role=status), presence and,
 * for the owner, Share.
 */
export function CanvasHeader({ canvasId, title, adapter, canShare }: CanvasHeaderProps) {
  const [status, setStatus] = useState<SyncStatus>(adapter.status);
  const [sharing, setSharing] = useState(false);
  const shareRef = useRef<HTMLButtonElement>(null);

  const closeShare = () => {
    setSharing(false);
    shareRef.current?.focus();
  };

  useEffect(() => {
    const delayed = createDelayedStatus(adapter.status, setStatus);
    const unsubscribe = adapter.subscribeStatus((next) => delayed.set(next));
    return () => {
      unsubscribe();
      delayed.dispose();
    };
  }, [adapter]);

  return (
    <>
      <header className={styles.header} data-ui-overlay="">
        <Link href="/dashboard" className={styles.back}>
          &larr; Dashboard
        </Link>
        <span className={styles.title} title={title}>
          {title}
        </span>
        <span className={styles.status} data-status={status} role="status" aria-live="polite">
          {STATUS_LABELS[status]}
        </span>
        <PresenceList />
        {canShare && (
          <button
            ref={shareRef}
            type="button"
            className={styles.share}
            aria-haspopup="dialog"
            // Overlay buttons never keep focus after a mouse click (Space must not press them).
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setSharing(true)}
          >
            Share
          </button>
        )}
      </header>
      {sharing && <ShareDialog canvasId={canvasId} onClose={closeShare} />}
    </>
  );
}
