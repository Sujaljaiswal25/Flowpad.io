import { hasRole, SHARE_LINK_ROLES, type Role } from "./api-schemas.js";

// Pure share link rules (LLD 4, task 4.3). The server passes its own clock in.

/** Longest allowed expiry when creating or resetting a link. */
export const SHARE_LINK_MAX_EXPIRY_DAYS = 365;

const DAY_MS = 86_400_000;

/** Expired from the instant `expiresAt` is reached (not one millisecond later). */
export function isLinkExpired(expiresAt: Date | null, now: Date): boolean {
  return expiresAt !== null && expiresAt.getTime() <= now.getTime();
}

/** The link as stored, or null when no row has the token (unknown, or revoked: deleted). */
export type JoinLink = { role: Role; expiresAt: Date | null } | null;

export type JoinDecision =
  | { kind: "invalid" }
  | { kind: "create"; role: Role }
  | { kind: "upgrade"; role: Role }
  | { kind: "keep"; role: Role };

/**
 * What joining through a link does. Unknown, revoked and expired all give the same
 * `invalid`. A new member gets the link's role; an existing member is upgraded, never
 * downgraded (an OWNER stays OWNER). A stored OWNER link (never created by code) is invalid.
 */
export function decideJoin(link: JoinLink, currentRole: Role | null, now: Date): JoinDecision {
  if (!link || isLinkExpired(link.expiresAt, now)) return { kind: "invalid" };
  if (!(SHARE_LINK_ROLES as readonly Role[]).includes(link.role)) return { kind: "invalid" };
  if (currentRole === null) return { kind: "create", role: link.role };
  if (hasRole(currentRole, link.role)) return { kind: "keep", role: currentRole };
  return { kind: "upgrade", role: link.role };
}

/**
 * The checks on a requested `expiresAt` that need a clock: strictly in the future and at
 * most SHARE_LINK_MAX_EXPIRY_DAYS ahead. Returns a message, or null when acceptable.
 */
export function checkShareExpiry(expiresAt: string | null | undefined, now: Date): string | null {
  if (expiresAt === null || expiresAt === undefined) return null;
  const time = new Date(expiresAt).getTime();
  if (time <= now.getTime()) return "The expiry must be in the future.";
  if (time > now.getTime() + SHARE_LINK_MAX_EXPIRY_DAYS * DAY_MS) {
    return `The expiry must be at most ${SHARE_LINK_MAX_EXPIRY_DAYS} days ahead.`;
  }
  return null;
}
