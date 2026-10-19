"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { SyncStatus } from "../../lib/sync/sync-adapter";
import { createDelayedStatus, STATUS_LABELS } from "../../lib/sync/status-label";
import type { WsAdapter } from "../../lib/sync/ws-adapter";
import styles from "./CanvasHeader.module.css";
import { PresenceList } from "./PresenceList";

/** Back to the dashboard, the canvas title, the save status (role=status) and presence. */
export function CanvasHeader({ title, adapter }: { title: string; adapter: WsAdapter }) {
  const [status, setStatus] = useState<SyncStatus>(adapter.status);

  useEffect(() => {
    const delayed = createDelayedStatus(adapter.status, setStatus);
    const unsubscribe = adapter.subscribeStatus((next) => delayed.set(next));
    return () => {
      unsubscribe();
      delayed.dispose();
    };
  }, [adapter]);

  return (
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
    </header>
  );
}
