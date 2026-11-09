import type { SignOutResult } from "@/features/auth/lib/sign-out-result";
import { NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import type { SyncStatus } from "@/shared/sync/sync-adapter";

// Sign-out rules of the user menu (U5.1).

export const SIGN_OUT_FAILED_MESSAGE = "Could not sign out. Please try again.";

export const UNSAVED_SIGN_OUT_TEXT = "You have changes that are not saved yet. Sign out anyway?";

/**
 * Inside the editor: ask before signing out while changes are not confirmed by the server.
 * Same rule as the canvas page's beforeunload warning (saving, or offline with changes).
 */
export function signOutNeedsConfirm(status: SyncStatus, hasUnsavedChanges: boolean): boolean {
  return (status === "saving" || status === "offline") && hasUnsavedChanges;
}

/** The error toast for a sign-out that left the user signed in; null when there is none. */
export function signOutMessage(result: SignOutResult): string | null {
  if (result === "network") return NETWORK_ERROR_MESSAGE;
  if (result === "failed") return SIGN_OUT_FAILED_MESSAGE;
  return null;
}
