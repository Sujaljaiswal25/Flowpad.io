"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { SyncStatus, SyncAdapter } from "@/shared/sync/sync-adapter";
import { Button } from "@/shared/ui/Button";
import { guestSaveStatus } from "@/shared/ui/lib/save-status";
import { SaveStatus } from "@/shared/ui/SaveStatus";
import styles from "./GuestHeader.module.css";

/**
 * /draw only (UI task U6.4): the guest version of the canvas header, top right. The save
 * status ("Saved in this browser", or "Could not save in this browser" when localStorage
 * cannot be written) and Sign in in place of Share and presence. No session, no API.
 */
export function GuestHeader({ adapter, children }: { adapter: SyncAdapter; children?: ReactNode }) {
  const [status, setStatus] = useState<SyncStatus>(adapter.status);
  useEffect(() => adapter.subscribeStatus(setStatus), [adapter]);
  const view = guestSaveStatus(status);
  return (
    <header className={styles.header} data-ui-overlay="">
      <SaveStatus
        className={styles.status}
        label={view.label}
        tone={view.tone}
        alert={view.alert}
      />
      {children}
      <Button href="/signin" size="sm" onMouseDown={(event) => event.preventDefault()}>
        Sign in
      </Button>
    </header>
  );
}
