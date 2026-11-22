import request from "supertest";
import { describe, expect, it } from "vitest";
import { createJwt } from "../../../../src/platform/auth/jwt.js";
import { buildTestApp, testRouter, TEST_JWT_SECRET } from "../../../fixtures/test-app.js";
import { createRequireAuth } from "../../../../src/platform/auth/require-auth.js";

const jwt = createJwt(TEST_JWT_SECRET);

function app() {
  const routes = testRouter("get", "/private", createRequireAuth(jwt, true), (req, res) => {
    res.json({ user: req.user });
  });
  return buildTestApp({ routes });
}

describe("requireAuth", () => {
  it("sets req.user from a valid session cookie", async () => {
    const token = await jwt.signSession("user-1");
    const res = await request(app()).get("/api/v1/test/private").set("Cookie", `token=${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { id: "user-1" } });
  });

  it("rejects a missing cookie with UNAUTHENTICATED", async () => {
    const res = await request(app()).get("/api/v1/test/private");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("rejects a bad token", async () => {
    const res = await request(app()).get("/api/v1/test/private").set("Cookie", "token=garbage");
    expect(res.status).toBe(401);
  });

  it("rejects a ws ticket used as a session", async () => {
    const ticket = await jwt.signWsTicket("user-1");
    const res = await request(app()).get("/api/v1/test/private").set("Cookie", `token=${ticket}`);
    expect(res.status).toBe(401);
  });

  it("ignores an Authorization header (cookie only)", async () => {
    const token = await jwt.signSession("user-1");
    const res = await request(app())
      .get("/api/v1/test/private")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("clears the cookie (same options as when set) when a token is present but invalid", async () => {
    const res = await request(app()).get("/api/v1/test/private").set("Cookie", "token=garbage");
    expect(res.status).toBe(401);
    const cookie = res.headers["set-cookie"]?.[0] ?? "";
    expect(cookie).toMatch(/^token=;/);
    for (const flag of [
      "Path=/",
      "HttpOnly",
      "Secure",
      "SameSite=None",
      "Expires=Thu, 01 Jan 1970",
    ]) {
      expect(cookie).toContain(flag);
    }
  });

  it("clears the cookie when the token has expired", async () => {
    const longAgo = Date.now() - 8 * 24 * 60 * 60 * 1000;
    const expired = await createJwt(TEST_JWT_SECRET, () => new Date(longAgo)).signSession("u");
    const res = await request(app()).get("/api/v1/test/private").set("Cookie", `token=${expired}`);
    expect(res.status).toBe(401);
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^token=;/);
  });

  it("sends no Set-Cookie when there was no cookie, or when the token is valid", async () => {
    const missing = await request(app()).get("/api/v1/test/private");
    expect(missing.headers["set-cookie"]).toBeUndefined();
    const token = await jwt.signSession("user-1");
    const ok = await request(app()).get("/api/v1/test/private").set("Cookie", `token=${token}`);
    expect(ok.headers["set-cookie"]).toBeUndefined();
  });
});
