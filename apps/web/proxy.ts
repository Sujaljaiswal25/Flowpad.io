import { NextResponse, type NextRequest } from "next/server";
import { proxyRedirect, referrerPolicyFor, SESSION_COOKIE } from "@/features/auth/lib/route-rules";

/**
 * Route protection for UX only (LLD 7.1): checks that the session cookie exists, never
 * calls the API. The API server is the real check. Responses it lets through are
 * `no-store`, so Back after sign-out does not show a cached signed-in page. Pages whose URL
 * can hold a share token also get `Referrer-Policy: no-referrer`.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const target = proxyRedirect(pathname, search, request.cookies.has(SESSION_COOKIE));
  const response = target
    ? NextResponse.redirect(new URL(target, request.url))
    : NextResponse.next();
  // Share tokens in /join/<token> and in /signin?next=... never leave in a Referer.
  const referrerPolicy = referrerPolicyFor(pathname);
  if (referrerPolicy) response.headers.set("Referrer-Policy", referrerPolicy);
  if (!target) response.headers.set("Cache-Control", "no-store");
  return response;
}

// Must equal PROXY_MATCHER in features/auth/lib/route-rules.ts (tested); Next.js needs a literal.
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/settings/:path*",
    "/canvas/:path*",
    "/join/:path*",
    "/signin",
    "/signup",
  ],
};
