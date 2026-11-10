import { describe, expect, it } from "vitest";
import { PROXY_MATCHER, proxyRedirect, referrerPolicyFor, signinUrl } from "./route-rules";
import { safeNextPath } from "./safe-next-path";

describe("signinUrl", () => {
  it("adds next (encoded) and no reason by default", () => {
    expect(signinUrl("/canvas/c1?x=1")).toBe("/signin?next=%2Fcanvas%2Fc1%3Fx%3D1");
    expect(signinUrl("/dashboard", {})).toBe("/signin?next=%2Fdashboard");
  });

  it("adds reason=expired only when asked (the loop guard)", () => {
    expect(signinUrl("/canvas/c1", { expired: true })).toBe(
      "/signin?next=%2Fcanvas%2Fc1&reason=expired",
    );
    expect(signinUrl("/canvas/c1", { expired: false })).toBe("/signin?next=%2Fcanvas%2Fc1");
  });

  it("is never expired for proxy redirects", () => {
    expect(proxyRedirect("/canvas/c1", "", false)).not.toContain("reason");
  });
});

describe("proxyRedirect", () => {
  it("sends a protected path without a cookie to /signin with next (query kept, encoded)", () => {
    expect(proxyRedirect("/dashboard", "", false)).toBe("/signin?next=%2Fdashboard");
    expect(proxyRedirect("/canvas/abc", "?x=1&y=a%20b", false)).toBe(
      "/signin?next=%2Fcanvas%2Fabc%3Fx%3D1%26y%3Da%2520b",
    );
    expect(proxyRedirect("/join/tok", "", false)).toBe("/signin?next=%2Fjoin%2Ftok");
  });

  it("lets a protected path with a cookie through", () => {
    expect(proxyRedirect("/dashboard", "", true)).toBeNull();
    expect(proxyRedirect("/canvas/abc", "?x=1", true)).toBeNull();
  });

  it("sends a signed-in user away from /signin and /signup", () => {
    expect(proxyRedirect("/signin", "?next=%2Fcanvas%2Fa", true)).toBe("/dashboard");
    expect(proxyRedirect("/signup", "", true)).toBe("/dashboard");
    expect(proxyRedirect("/signin", "", false)).toBeNull();
  });

  it("never touches public paths", () => {
    for (const path of [
      "/",
      "/draw",
      "/privacy",
      "/dashboardx",
      "/settingsx",
      "/canvases",
      "/_next/static/a.js",
      "/favicon.ico",
    ]) {
      expect(proxyRedirect(path, "", false)).toBeNull();
      expect(proxyRedirect(path, "", true)).toBeNull();
    }
  });
});

describe("proxyRedirect for /settings", () => {
  it("protects /settings, with a query string and with a trailing slash", () => {
    expect(proxyRedirect("/settings", "", false)).toBe("/signin?next=%2Fsettings");
    expect(proxyRedirect("/settings", "?tab=1", false)).toBe("/signin?next=%2Fsettings%3Ftab%3D1");
    expect(proxyRedirect("/settings/", "", false)).toBe("/signin?next=%2Fsettings%2F");
  });

  it("lets /settings through with a cookie", () => {
    expect(proxyRedirect("/settings", "", true)).toBeNull();
    expect(proxyRedirect("/settings/", "?tab=1", true)).toBeNull();
  });

  it("leaves /settingsx public", () => {
    expect(proxyRedirect("/settingsx", "", false)).toBeNull();
  });

  it("round-trips next back to /settings after sign-in (through safeNextPath)", () => {
    for (const [path, search] of [
      ["/settings", ""],
      ["/settings", "?tab=1"],
    ] as const) {
      const target = proxyRedirect(path, search, false);
      const next = new URL(target ?? "", "http://localhost").searchParams.get("next");
      expect(safeNextPath(next)).toBe(path + search);
    }
  });
});

describe("PROXY_MATCHER", () => {
  it("lists only the protected and auth routes (not /, /draw, _next or static files)", () => {
    expect(PROXY_MATCHER).toEqual([
      "/dashboard/:path*",
      "/settings/:path*",
      "/canvas/:path*",
      "/join/:path*",
      "/signin",
      "/signup",
    ]);
  });

  it("leaves the public /privacy page out (it must never run the proxy)", () => {
    expect(PROXY_MATCHER.some((entry) => entry.startsWith("/privacy"))).toBe(false);
  });
});

describe("referrerPolicyFor", () => {
  it("sends no Referer from the join page and the auth pages (their URLs can hold a token)", () => {
    for (const path of ["/join", "/join/abc_-123", "/signin", "/signup"]) {
      expect(referrerPolicyFor(path)).toBe("no-referrer");
    }
  });

  it("leaves other pages to the default policy", () => {
    for (const path of ["/dashboard", "/canvas/abc", "/joinx", "/"]) {
      expect(referrerPolicyFor(path)).toBeNull();
    }
  });
});
