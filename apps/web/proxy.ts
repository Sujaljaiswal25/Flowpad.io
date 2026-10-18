import { NextResponse, type NextRequest } from "next/server";
import { proxyRedirect, SESSION_COOKIE } from "./lib/auth/route-rules";

/**
 * Route protection for UX only (LLD 7.1): checks that the session cookie exists, never
 * calls the API. The API server is the real check. Responses it lets through are
 * `no-store`, so Back after sign-out does not show a cached signed-in page.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const target = proxyRedirect(pathname, search, request.cookies.has(SESSION_COOKIE));
  if (target) return NextResponse.redirect(new URL(target, request.url));
  const response = NextResponse.next();
  response.headers.set("Cache-Control", "no-store");
  return response;
}

// Must equal PROXY_MATCHER in lib/auth/route-rules.ts (tested); Next.js needs a literal.
export const config = {
  matcher: ["/dashboard/:path*", "/canvas/:path*", "/join/:path*", "/signin", "/signup"],
};
