"use client";

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { SyncStatus, SyncAdapter } from "@/shared/sync/sync-adapter";
import { Button } from "@/shared/ui/Button";
import { cx } from "@/shared/ui/lib/overlay";
import { GUEST_STORAGE_FULL, guestSaveStatus } from "@/shared/ui/lib/save-status";
import { useCompactLayout } from "@/shared/ui/lib/use-media-query";
import { SaveStatus } from "@/shared/ui/SaveStatus";
import { StatusMessage } from "@/shared/ui/StatusMessage";
import type { Status } from "@/shared/ui/StatusMessage";
import styles from "./GuestHeader.module.css";

/**
 * /draw only (UI task U6.4): the guest version of the canvas header, top right. The save
 * status ("Saved in this browser", or "Could not save in this browser" when localStorage
 * cannot be written) and Sign in in place of Share and presence. No session, no API.
 * Under 768 px (U6.6) a saved status is just the dot (title on the dot, text kept for screen
 * readers); a failure keeps its text. A full storage also gets a toast that says what to do.
 */
export function GuestHeader({ adapter, children }: { adapter: SyncAdapter; children?: ReactNode }) {
  const [status, setStatus] = useState<SyncStatus>(adapter.status);
  useEffect(() => adapter.subscribeStatus(setStatus), [adapter]);
  const [full, setFull] = useState<Status | null>(null);
  useEffect(
    () => adapter.subscribeStorageFull?.(() => setFull({ text: GUEST_STORAGE_FULL, error: true })),
    [adapter],
  );
  const dismissFull = useCallback(() => setFull(null), []);
  const compact = useCompactLayout();
  const view = guestSaveStatus(status);
  const quiet = compact && view.tone === "success";
  return (
    <>
      <header className={styles.header} data-ui-overlay="">
        <SaveStatus
          className={cx(styles.status, quiet && styles.statusQuiet)}
          label={view.label}
          tone={view.tone}
          alert={view.alert}
          dotTitle={quiet ? view.label : undefined}
        />
        {children}
        <Button
          href="/signin"
          size="sm"
          className={styles.signIn}
          onMouseDown={(event) => event.preventDefault()}
        >
          Sign in
        </Button>
      </header>
      <StatusMessage status={full} onDismiss={dismissFull} />
    </>
  );
}
