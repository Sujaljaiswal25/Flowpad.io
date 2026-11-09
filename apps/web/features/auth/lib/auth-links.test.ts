import { describe, expect, it } from "vitest";
import { authSwitchHref, isSessionExpired, urlWithoutReason } from "./auth-links";
import { DEFAULT_NEXT_PATH } from "./safe-next-path";

describe("authSwitchHref", () => {
  it("links to the other page without next when next is the default", () => {
    expect(authSwitchHref("/signup", DEFAULT_NEXT_PATH)).toBe("/signup");
    expect(authSwitchHref("/signin", DEFAULT_NEXT_PATH)).toBe("/signin");
  });

  it("keeps a non-default next, URL-encoded (query included)", () => {
    expect(authSwitchHref("/signin", "/join/abc_-1?x=1")).toBe(
      "/signin?next=%2Fjoin%2Fabc_-1%3Fx%3D1",
    );
    expect(authSwitchHref("/signup", "/canvas/c1")).toBe("/signup?next=%2Fcanvas%2Fc1");
  });

  it("runs next through safeNextPath again and never carries reason", () => {
    expect(authSwitchHref("/signup", "//evil.example")).toBe("/signup");
    expect(authSwitchHref("/signup", "https://evil.example/x")).toBe("/signup");
    expect(authSwitchHref("/signin", "/canvas/c1")).not.toContain("reason");
  });
});

describe("isSessionExpired", () => {
  it("is true only for the exact string expired", () => {
    expect(isSessionExpired("expired")).toBe(true);
    for (const value of [
      undefined,
      "",
      "Expired",
      "expired ",
      "x",
      ["expired"],
      ["expired", "x"],
    ]) {
      expect(isSessionExpired(value)).toBe(false);
    }
  });
});

describe("urlWithoutReason", () => {
  it("drops reason and keeps next and anything else", () => {
    expect(urlWithoutReason("/signin", "?next=%2Fcanvas%2Fc1&reason=expired")).toBe(
      "/signin?next=%2Fcanvas%2Fc1",
    );
    expect(urlWithoutReason("/signin", "?reason=expired&next=%2Fjoin%2Fabc")).toBe(
      "/signin?next=%2Fjoin%2Fabc",
    );
    expect(urlWithoutReason("/signin", "?reason=expired")).toBe("/signin");
    expect(urlWithoutReason("/signin", "?reason=expired&reason=x")).toBe("/signin");
  });

  it("leaves a URL without reason as it is", () => {
    expect(urlWithoutReason("/signin", "")).toBe("/signin");
    expect(urlWithoutReason("/signin", "?next=%2Fdashboard")).toBe("/signin?next=%2Fdashboard");
  });
});
