import type { SyncStatus } from "@/shared/sync/sync-adapter";

// The save status shown next to the dot in the editor headers (UI task U6.4). Pure: callers
// pass the DISPLAYED status (signed in: the delayed one, "Saving…" only after 500 ms), so
// the dot always matches the text. The text carries the meaning; the dot is decoration.

/**
 * Dot colors, mapped to tokens by SaveStatus: success green, warning amber, neutral gray.
 * offline is its own look (U8): a warning-tinted pill with an icon in place of the dot.
 */
export type SaveStatusTone = "success" | "warning" | "neutral" | "offline";

const TONES: Record<SyncStatus, SaveStatusTone> = {
  saved: "success",
  saving: "warning",
  offline: "offline",
  connecting: "neutral",
};

/** Signed-in header: saved green, saving amber, connecting gray, offline a distinct pill. */
export function saveStatusTone(status: SyncStatus): SaveStatusTone {
  return TONES[status];
}

export const GUEST_SAVED = "Saved in this browser";
export const GUEST_SAVE_FAILED = "Could not save in this browser";
/** The toast when the write failed because the browser's quota is used up. */
export const GUEST_STORAGE_FULL =
  "Browser storage is full. Sign in to save bigger canvases or remove an image.";

/** Guests on /draw (localStorage): offline means the browser storage could not be written. */
export function guestSaveStatus(status: SyncStatus): {
  label: string;
  tone: SaveStatusTone;
  alert: boolean;
} {
  return status === "offline"
    ? { label: GUEST_SAVE_FAILED, tone: "warning", alert: true }
    : { label: GUEST_SAVED, tone: "success", alert: false };
}
