import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import {
  clearSessionCookie,
  SESSION_COOKIE,
  sessionCookieOptions,
  setSessionCookie,
} from "../../../../src/platform/auth/session-cookie.js";

describe("session cookie options", () => {
  it("is httpOnly, SameSite=Lax, path /, 7 days, Secure only when asked", () => {
    expect(sessionCookieOptions(false)).toEqual({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: false,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    expect(sessionCookieOptions(true).secure).toBe(true);
  });
});

function cookieApp(secure: boolean) {
  const app = express();
  app.get("/set", (_req, res) => {
    setSessionCookie(res, "jwt-value", secure);
    res.end();
  });
  app.get("/clear", (_req, res) => {
    clearSessionCookie(res, secure);
    res.end();
  });
  return app;
}

describe("Set-Cookie", () => {
  it("sets the token cookie with every flag", async () => {
    const res = await request(cookieApp(true)).get("/set");
    const cookie = res.headers["set-cookie"]?.[0] ?? "";
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=jwt-value;`));
    expect(cookie).toContain("Max-Age=604800");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("omits Secure outside production", async () => {
    const res = await request(cookieApp(false)).get("/set");
    expect(res.headers["set-cookie"]?.[0]).not.toContain("Secure");
  });

  it("clears with the same path and flags", async () => {
    const res = await request(cookieApp(true)).get("/clear");
    const cookie = res.headers["set-cookie"]?.[0] ?? "";
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
    expect(cookie).toContain("Expires=Thu, 01 Jan 1970");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });
});
