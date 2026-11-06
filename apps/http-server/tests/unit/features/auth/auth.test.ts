import request from "supertest";
import { describe, expect, it } from "vitest";
import { createAuthRateLimiter } from "../../../../src/platform/http/rate-limit.js";
import { buildTestApp } from "../../../fixtures/test-app.js";

// Unit tests without a database. The routes against PostgreSQL are in auth.int.test.ts.

describe("/auth responses", () => {
  it("are Cache-Control: no-store, including errors and 404s", async () => {
    const app = buildTestApp();
    const signout = await request(app).post("/api/v1/auth/signout");
    expect(signout.status).toBe(204);
    expect(signout.headers["cache-control"]).toBe("no-store");

    const me = await request(app).get("/api/v1/auth/me");
    expect(me.status).toBe(401);
    expect(me.headers["cache-control"]).toBe("no-store");

    const unknown = await request(app).get("/api/v1/auth/nope");
    expect(unknown.headers["cache-control"]).toBe("no-store");
  });

  it("are no-store when rate limited", async () => {
    const app = buildTestApp({ authBackstopRateLimiter: createAuthRateLimiter({ limit: 0 }) });
    const res = await request(app).get("/api/v1/auth/me");
    expect(res.status).toBe(429);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("leaves other routes alone", async () => {
    const res = await request(buildTestApp()).get("/api/v1/health");
    expect(res.headers["cache-control"]).toBeUndefined();
  });

  it("signout needs no session and always clears the cookie", async () => {
    const res = await request(buildTestApp())
      .post("/api/v1/auth/signout")
      .set("Cookie", "token=expired-or-garbage");
    expect(res.status).toBe(204);
    expect(res.headers["set-cookie"]?.[0]).toMatch(/^token=;.*Path=\/.*HttpOnly.*SameSite=Lax/);
  });

  it("validates the signup body before touching the database", async () => {
    const res = await request(buildTestApp())
      .post("/api/v1/auth/signup")
      .send({ name: "Ada", email: "ada@example.com", password: "short" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.text).not.toContain('short"');
  });
});
