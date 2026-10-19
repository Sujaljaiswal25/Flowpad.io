import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../test/test-app.js";
import { createAuthRateLimiter, createShareJoinRateLimiter } from "./rate-limit.js";

const tinyApp = () => buildTestApp({ authRateLimiter: createAuthRateLimiter({ limit: 2 }) });

describe("auth rate limit", () => {
  it("returns RATE_LIMITED with Retry-After once the limit is hit", async () => {
    const app = tinyApp();
    expect((await request(app).post("/api/v1/auth/signin").send({})).status).not.toBe(429);
    expect((await request(app).post("/api/v1/auth/signin").send({})).status).not.toBe(429);
    const res = await request(app).post("/api/v1/auth/signin").send({});
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("counts unknown /auth/... paths too", async () => {
    const app = tinyApp();
    await request(app).get("/api/v1/auth/a");
    await request(app).get("/api/v1/auth/b/c");
    expect((await request(app).get("/api/v1/auth/whatever")).status).toBe(429);
  });

  it("does not limit /health", async () => {
    const app = tinyApp();
    for (let i = 0; i < 5; i++) {
      expect((await request(app).get("/api/v1/health")).status).toBe(200);
    }
  });

  it("defaults to 10 requests per minute", async () => {
    const app = buildTestApp({ authRateLimiter: createAuthRateLimiter() });
    for (let i = 0; i < 10; i++) {
      expect((await request(app).get("/api/v1/auth/me")).status).not.toBe(429);
    }
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(429);
  });
});

describe("share join rate limit", () => {
  const path = `/api/v1/share/${"a".repeat(43)}/join`;

  it("defaults to 30 requests per minute per IP, before the session check", async () => {
    const app = buildTestApp({ shareJoinRateLimiter: createShareJoinRateLimiter() });
    for (let i = 0; i < 30; i++) {
      expect((await request(app).post(path).send({})).status).toBe(401);
    }
    const res = await request(app).post(path).send({});
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("does not share its budget with /auth", async () => {
    const app = buildTestApp({
      authRateLimiter: createAuthRateLimiter({ limit: 1 }),
      shareJoinRateLimiter: createShareJoinRateLimiter({ limit: 1 }),
    });
    expect((await request(app).post(path).send({})).status).toBe(401);
    expect((await request(app).get("/api/v1/auth/me")).status).toBe(401);
    expect((await request(app).post(path).send({})).status).toBe(429);
  });
});
