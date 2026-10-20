"use client";

import type { Role } from "@repo/common";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { effectiveRole } from "../../lib/canvas/read-only-ui";
import { useEditorStore } from "../../lib/store/editor-store-context";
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
  /** The role from the page's GET: shown only until the server's role is in the store. */
  pageRole: Role;
}

/**
 * Back to the dashboard, the canvas title, the save status (role=status), presence, a
 * "View only" badge for viewers and, for the owner, Share (UX only: the server checks the
 * role again). The role follows room_state and role_changed live.
 */
export function CanvasHeader({ canvasId, title, adapter, pageRole }: CanvasHeaderProps) {
  const role = effectiveRole(
    pageRole,
    useEditorStore((state) => state.role),
  );
  const canShare = role === "OWNER";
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
        {role === "VIEWER" && <span className={styles.viewOnly}>View only</span>}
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
      {sharing && canShare && <ShareDialog canvasId={canvasId} onClose={closeShare} />}
    </>
  );
}
