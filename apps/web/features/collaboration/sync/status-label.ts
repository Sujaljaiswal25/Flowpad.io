import type { SyncStatus } from "@/shared/sync/sync-adapter";

// The save status label in the signed-in canvas header.

export const STATUS_LABELS: Record<SyncStatus, string> = {
  connecting: "Connecting…",
  saving: "Saving…",
  saved: "All changes saved",
  offline: "Offline - changes will sync when you reconnect",
};

/** "Saving…" appears only when saving lasts this long, so quick saves do not flicker. */
export const SAVING_LABEL_DELAY_MS = 500;

/** The status to show: like the adapter's, but "saving" only after it lasted the delay. */
export function createDelayedStatus(initial: SyncStatus, onShow: (status: SyncStatus) => void) {
  let shown = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = (status: SyncStatus) => {
    if (status === shown) return;
    shown = status;
    onShow(status);
  };
  return {
    set(status: SyncStatus) {
      clearTimeout(timer);
      timer = undefined;
      if (status === "saving") timer = setTimeout(() => show("saving"), SAVING_LABEL_DELAY_MS);
      else show(status);
    },
    dispose() {
      clearTimeout(timer);
    },
  };
}
