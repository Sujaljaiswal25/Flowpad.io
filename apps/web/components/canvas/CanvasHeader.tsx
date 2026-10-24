"use client";

import type { Role } from "@repo/common";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { aiPanelVisible } from "../../lib/ai/ai-panel";
import { effectiveRole } from "../../lib/canvas/read-only-ui";
import { useEditorStore } from "../../lib/store/editor-store-context";
import type { SyncStatus } from "../../lib/sync/sync-adapter";
import { createDelayedStatus, STATUS_LABELS } from "../../lib/sync/status-label";
import type { WsAdapter } from "../../lib/sync/ws-adapter";
import { AI_PANEL_ID } from "./AiPanel";
import styles from "./CanvasHeader.module.css";
import { PresenceList } from "./PresenceList";
import { MembersDialog } from "./MembersDialog";
import { ShareDialog } from "./ShareDialog";

interface CanvasHeaderProps {
  canvasId: string;
  title: string;
  adapter: WsAdapter;
  /** The role from the page's GET: shown only until the server's role is in the store. */
  pageRole: Role;
  /** Non-owners: leave the canvas (MembersDialog). Rejects on failure. */
  onLeave(): Promise<void>;
  /** Whether the AI card is open (CanvasSession renders it). */
  aiOpen: boolean;
  onAiToggle(): void;
}

/**
 * Back to the dashboard, the canvas title, the save status (role=status), presence, a
 * "View only" badge for viewers and, for the owner, Share (links and members); for the
 * others, Members (read-only, with Leave). UX only: the server checks the role again. The
 * role follows room_state and role_changed live.
 */
export function CanvasHeader({
  canvasId,
  title,
  adapter,
  pageRole,
  onLeave,
  aiOpen,
  onAiToggle,
}: CanvasHeaderProps) {
  const liveRole = useEditorStore((state) => state.role);
  const role = effectiveRole(pageRole, liveRole);
  // The AI toggle follows the store role only, like the panel (never the page's GET role).
  const showAi = aiPanelVisible(liveRole);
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
        {showAi && (
          <button
            type="button"
            className={styles.ai}
            aria-expanded={aiOpen}
            aria-controls={AI_PANEL_ID}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onAiToggle}
          >
            AI
          </button>
        )}
        {
          <button
            ref={shareRef}
            type="button"
            className={styles.share}
            aria-haspopup="dialog"
            // Overlay buttons never keep focus after a mouse click (Space must not press them).
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setSharing(true)}
          >
            {canShare ? "Share" : "Members"}
          </button>
        }
      </header>
      {sharing &&
        (canShare ? (
          <ShareDialog canvasId={canvasId} onClose={closeShare} />
        ) : (
          <MembersDialog canvasId={canvasId} onLeave={onLeave} onClose={closeShare} />
        ))}
    </>
  );
}
