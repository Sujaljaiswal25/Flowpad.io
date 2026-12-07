"use client";

import type { Role } from "@repo/common";
import { ArrowLeft, Share2, Sparkles, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";
import { aiPanelVisible, AI_PANEL_ID } from "@/features/ai";
import { effectiveRole, useEditorStore } from "@/features/editor";
import type { SyncStatus } from "@/shared/sync/sync-adapter";
import { Badge } from "@/shared/ui/Badge";
import { Button } from "@/shared/ui/Button";
import { cx } from "@/shared/ui/lib/overlay";
import { saveStatusTone } from "@/shared/ui/lib/save-status";
import { useCompactLayout } from "@/shared/ui/lib/use-media-query";
import { SaveStatus } from "@/shared/ui/SaveStatus";
import { createDelayedStatus, STATUS_LABELS } from "../sync/status-label";
import type { WsAdapter } from "../sync/ws-adapter";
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
 * A floating pill at the top right (U6.4): back to the dashboard (icon), the canvas title
 * (truncates), the save status (dot + text, role=status), presence, a
 * "View only" badge for viewers and, for the owner, Share (links and members); for the
 * others, Members (read-only, with Leave). UX only: the server checks the role again. The
 * role follows room_state and role_changed live.
 *
 * Under 768 px (U6.6) it shrinks: the title truncates, presence is you plus "+N", AI and
 * Share are icon buttons (their text stays in the DOM, visually hidden, as the accessible
 * name) and a saved status is just the dot (title on the dot, text kept for screen readers).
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
  const compact = useCompactLayout();
  const liveRole = useEditorStore((state) => state.role);
  const role = effectiveRole(pageRole, liveRole);
  // The AI toggle follows the store role only, like the panel (never the page's GET role).
  const showAi = aiPanelVisible(liveRole);
  const canShare = role === "OWNER";
  const [status, setStatus] = useState<SyncStatus>(adapter.status);
  const tone = saveStatusTone(status);
  // Saved on a phone: only the dot (the text stays in the DOM for screen readers).
  const quiet = compact && tone === "success";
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
        <Link
          href="/dashboard"
          className={styles.back}
          aria-label="Back to dashboard"
          title="Back to dashboard"
          onMouseDown={keepCanvasFocus}
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </Link>
        <span className={styles.title} title={title}>
          {title}
        </span>
        {/* The one status region of the header; the dot follows the delayed status. */}
        <SaveStatus
          className={cx(
            styles.status,
            quiet && styles.statusQuiet,
            tone === "offline" && styles.statusOffline,
          )}
          label={STATUS_LABELS[status]}
          tone={tone}
          dotTitle={quiet ? STATUS_LABELS[status] : undefined}
        />
        {role === "VIEWER" && <Badge>View only</Badge>}
        <PresenceList maxAvatars={compact ? 1 : undefined} />
        {showAi && (
          <Button
            variant="secondary"
            size="sm"
            icon={<Sparkles size={14} />}
            className={cx(styles.button, compact && styles.iconOnly)}
            aria-expanded={aiOpen}
            aria-controls={AI_PANEL_ID}
            onMouseDown={keepCanvasFocus}
            onClick={onAiToggle}
          >
            <span className={compact ? styles.srOnly : undefined}>AI</span>
          </Button>
        )}
        <Button
          ref={shareRef}
          variant={canShare ? "primary" : "secondary"}
          size="sm"
          icon={canShare ? compact ? <Share2 size={16} /> : undefined : <Users size={14} />}
          className={cx(styles.button, compact && styles.iconOnly)}
          aria-haspopup="dialog"
          onMouseDown={keepCanvasFocus}
          onClick={() => setSharing(true)}
        >
          <span className={compact ? styles.srOnly : undefined}>
            {canShare ? "Share" : "Members"}
          </span>
        </Button>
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

// Overlay controls never keep focus after a mouse click (Space must not press them, and
// the canvas keeps Ctrl/Cmd+C/V).
function keepCanvasFocus(event: MouseEvent) {
  event.preventDefault();
}
