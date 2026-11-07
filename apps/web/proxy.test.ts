import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { PROXY_MATCHER } from "@/features/auth/lib/route-rules";
import { config, proxy } from "./proxy";

const request = (path: string, cookie?: string) =>
  new NextRequest(`http://localhost:3000${path}`, {
    headers: cookie ? { cookie } : {},
  });

describe("proxy", () => {
  it("uses the shared matcher", () => {
    expect(config.matcher).toEqual(PROXY_MATCHER);
  });

  it("redirects to /signin with the original path and query, encoded", () => {
    const res = proxy(request("/canvas/abc?view=1&x=a%20b"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe(
      "http://localhost:3000/signin?next=%2Fcanvas%2Fabc%3Fview%3D1%26x%3Da%2520b",
    );
  });

  it("only checks that the cookie exists, and marks the page no-store", () => {
    const res = proxy(request("/dashboard", "token=anything"));
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("sends a signed-in user from /signup to /dashboard", () => {
    const res = proxy(request("/signup", "token=x"));
    expect(res.headers.get("location")).toBe("http://localhost:3000/dashboard");
  });
});
