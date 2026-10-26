import { sanitizeDisplayName, type Member, type MemberRole, type Role } from "@repo/common";
import { ApiError } from "@/shared/api/api";
import type { WsFatal } from "../sync/ws-adapter";

// Members list helpers (task 4.5): order, optimistic updates, texts and the leave flow.

/** Owner first, then the current user, then by name. */
export function sortMembers(members: readonly Member[], currentUserId: string): Member[] {
  const rank = (m: Member) => (m.role === "OWNER" ? 0 : m.userId === currentUserId ? 1 : 2);
  return [...members].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      memberName(a.name).localeCompare(memberName(b.name), undefined, { sensitivity: "base" }),
  );
}

/** A copy with one member's role changed (optimistic; the old array is the rollback). */
export function withRole(members: readonly Member[], userId: string, role: MemberRole): Member[] {
  return members.map((m) => (m.userId === userId ? { ...m, role } : m));
}

export function withoutMember(members: readonly Member[], userId: string): Member[] {
  return members.filter((m) => m.userId !== userId);
}

/** Shown as text only, without control or bidi characters (CLAUDE.md rule 21). */
export function memberName(name: string): string {
  return sanitizeDisplayName(name) || "Unnamed member";
}

export function removeConfirmText(name: string): string {
  return `Remove ${memberName(name)} from this canvas? They lose access at once.`;
}

export const LEAVE_CONFIRM_TEXT =
  "Leave this canvas? You lose access until someone shares it with you again.";

export const ROLE_LABELS: Record<Role, string> = {
  OWNER: "Owner",
  EDITOR: "Editor",
  VIEWER: "Viewer",
};

export function membersErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 403) {
    return "Only the owner can change roles or remove members.";
  }
  if (error instanceof ApiError && error.status === 404) {
    return "That person is no longer a member. The list was refreshed.";
  }
  return "Something went wrong. Check your connection and try again.";
}

/**
 * Leaving closes this user's own sockets with 4403 too: while the leave request runs, a
 * "forbidden" stop is held back (no "No access" panel), dropped when the leave succeeded
 * (the page goes to the dashboard) and given back when it failed (then it was real).
 */
export function createLeaveGuard() {
  let leaving = false;
  let left = false;
  let held: WsFatal | null = null;
  return {
    start() {
      leaving = true;
    },
    filter(reason: WsFatal): WsFatal | null {
      if (reason !== "forbidden" || (!leaving && !left)) return reason;
      if (!left) held = reason;
      return null;
    },
    /** True: navigate away. */
    succeeded(): boolean {
      leaving = false;
      left = true;
      held = null;
      return true;
    },
    /** The fatal held back meanwhile, to show now. */
    failed(): WsFatal | null {
      leaving = false;
      const reason = held;
      held = null;
      return reason;
    },
  };
}

export type LeaveGuard = ReturnType<typeof createLeaveGuard>;

export type FatalOutcome = { kind: "dashboard" } | { kind: "panel"; title: string; text: string };

/**
 * What the canvas page does when the adapter stops for good (not for "unauthenticated",
 * which signs in again). The OWNER deleted the canvas themselves (another tab): back to the
 * dashboard. The OWNER role never changes, so the page's role is reliable for it.
 */
export function fatalOutcome(
  reason: "forbidden" | "not_found" | "unavailable",
  pageRole: Role,
): FatalOutcome {
  // A (re)join refused with 4404: the server answers a deleted canvas and a removed member
  // the same way (anti-probing, LLD 6.1), so the text names both. Never an OWNER's removal.
  if (reason === "unavailable") {
    return pageRole === "OWNER"
      ? { kind: "dashboard" }
      : {
          kind: "panel",
          title: "Canvas unavailable",
          text: "This canvas isn't available anymore. It may have been deleted, or your access may have been removed.",
        };
  }
  if (reason === "not_found") {
    return pageRole === "OWNER"
      ? { kind: "dashboard" }
      : { kind: "panel", title: "Canvas deleted", text: "This canvas was deleted by the owner." };
  }
  return { kind: "panel", title: "No access", text: "You no longer have access to this canvas." };
}

/**
 * Shows `next` at once, runs the request, and puts `previous` back if it fails (then
 * rethrows, so the caller shows the error).
 */
export async function optimistic<R>(
  set: (members: Member[]) => void,
  previous: Member[],
  next: Member[],
  request: () => Promise<R>,
): Promise<R> {
  set(next);
  try {
    return await request();
  } catch (error) {
    set(previous);
    throw error;
  }
}
