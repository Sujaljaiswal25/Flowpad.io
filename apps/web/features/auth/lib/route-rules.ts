// Which routes need a session (LLD 7.1). Used by proxy.ts, which only checks that the
// session cookie exists; the API server is the real check.

export const SESSION_COOKIE = "token";
export const SIGNED_IN_HOME = "/dashboard";
export const SIGNIN_PATH = "/signin";

const PROTECTED_PREFIXES = ["/dashboard", "/settings", "/canvas", "/join"];
export const AUTH_PAGES = ["/signin", "/signup"];

/**
 * The proxy matcher: only these routes, so /, /draw, _next and static files never run the
 * proxy. Must stay in sync with PROTECTED_PREFIXES and AUTH_PAGES (tested). proxy.ts
 * repeats it as a literal because Next.js reads the matcher statically.
 */
export const PROXY_MATCHER = [
  ...PROTECTED_PREFIXES.map((prefix) => `${prefix}/:path*`),
  ...AUTH_PAGES,
];

/** `path` is `prefix` itself or below it (so /dashboardx is not /dashboard). */
export function isUnder(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isAuthPage(pathname: string): boolean {
  return AUTH_PAGES.some((page) => isUnder(pathname, page));
}

/** The share link page; its URL holds the token until the page replaces it (rule 19). */
export const JOIN_PATH = "/join";

/**
 * `no-referrer` for pages whose URL can hold a share token: /join/<token>, and /signin and
 * /signup (their `next` can be /join/<token>). Null leaves the default policy.
 */
export function referrerPolicyFor(pathname: string): "no-referrer" | null {
  return isUnder(pathname, JOIN_PATH) || isAuthPage(pathname) ? "no-referrer" : null;
}

/** Query flag the sign-in page reads to say the session expired (auth-links.ts). */
export const SESSION_EXPIRED_REASON = "expired";

/**
 * `/signin?next=<path and query, URL-encoded>`. `expired` adds `&reason=expired`: only the
 * loop guard (SessionProvider) passes it, never the proxy.
 */
export function signinUrl(pathAndQuery: string, options: { expired?: boolean } = {}): string {
  const reason = options.expired ? `&reason=${SESSION_EXPIRED_REASON}` : "";
  return `${SIGNIN_PATH}?next=${encodeURIComponent(pathAndQuery)}${reason}`;
}

/** Where the proxy redirects, or null to let the request through. `search` includes "?". */
export function proxyRedirect(
  pathname: string,
  search: string,
  hasSessionCookie: boolean,
): string | null {
  const isProtected = PROTECTED_PREFIXES.some((prefix) => isUnder(pathname, prefix));
  if (isProtected && !hasSessionCookie) return signinUrl(pathname + search);
  if (isAuthPage(pathname) && hasSessionCookie) return SIGNED_IN_HOME;
  return null;
}
