import { describe, expect, it } from "vitest";
import { DASHBOARD_VIEW_COOKIE, parseViewCookie, serializeViewCookie } from "./view-cookie";

describe("parseViewCookie", () => {
  it("reads grid or list from a cookie header", () => {
    expect(parseViewCookie("theme=dark; dashboard-view=list")).toBe("list");
    expect(parseViewCookie("dashboard-view=grid")).toBe("grid");
  });

  it("falls back to grid for anything else", () => {
    for (const header of [
      undefined,
      "",
      "dashboard-view=",
      "dashboard-view=LIST",
      "x-dashboard-view=list",
      "dashboard-view=list2",
    ]) {
      expect(parseViewCookie(header)).toBe("grid");
    }
  });
});

describe("serializeViewCookie", () => {
  it("is a plain one-year cookie for the whole site (not httpOnly)", () => {
    const cookie = serializeViewCookie("list", { secure: false });
    expect(cookie).toBe(`${DASHBOARD_VIEW_COOKIE}=list; Path=/; Max-Age=31536000; SameSite=Lax`);
    expect(cookie).not.toMatch(/httponly/i);
  });

  it("adds Secure on https pages", () => {
    expect(serializeViewCookie("grid", { secure: true })).toMatch(/; Secure$/);
  });
});
