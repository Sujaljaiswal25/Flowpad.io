import { SESSION_EXPIRED_REASON } from "./route-rules";
import { DEFAULT_NEXT_PATH, safeNextPath } from "./safe-next-path";

// Links and query flags of the sign-in and sign-up pages (U4).

/**
 * The link to the other auth page: keeps `next` (checked by safeNextPath again) unless it
 * is the default, and never carries `reason`.
 */
export function authSwitchHref(path: "/signin" | "/signup", next: string): string {
  const safe = safeNextPath(next);
  return safe === DEFAULT_NEXT_PATH ? path : `${path}?next=${encodeURIComponent(safe)}`;
}

/** The `reason` query value means "the session expired" only as the exact string. */
export function isSessionExpired(reason: unknown): boolean {
  return reason === SESSION_EXPIRED_REASON;
}

/** The current URL without `reason` (for history.replaceState); `next` and the rest stay. */
export function urlWithoutReason(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  params.delete("reason");
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
