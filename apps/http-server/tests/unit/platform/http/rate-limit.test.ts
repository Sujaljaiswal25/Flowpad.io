import type { Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createJwt } from "../../../../src/platform/auth/jwt.js";
import { SESSION_COOKIE } from "../../../../src/platform/auth/session-cookie.js";
import { buildTestApp, TEST_JWT_SECRET, WEB_ORIGIN } from "../../../fixtures/test-app.js";
import {
  createAuthRateLimiter,
  createSessionRateLimiter,
  createShareJoinRateLimiter,
  createUserRateLimiter,
} from "../../../../src/platform/http/rate-limit.js";

const tinyApp = () => buildTestApp({ authRateLimiter: createAuthRateLimiter({ limit: 2 }) });
const jwt = createJwt(TEST_JWT_SECRET);
const cookieFor = async (userId: string) => `${SESSION_COOKIE}=${await jwt.signSession(userId)}`;

describe("auth rate limit (signup, signin: strict, per IP)", () => {
  it("returns RATE_LIMITED with Retry-After once the limit is hit", async () => {
    const app = tinyApp();
    expect((await request(app).post("/api/v1/auth/signin").send({})).status).not.toBe(429);
    expect((await request(app).post("/api/v1/auth/signin").send({})).status).not.toBe(429);
    const res = await request(app).post("/api/v1/auth/signin").send({});
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("signin brute force is limited at 10 per minute per IP, shared with signup", async () => {
    const app = buildTestApp({ authRateLimiter: createAuthRateLimiter() });
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post("/api/v1/auth/signup").send({})).status).toBe(400);
    }
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post("/api/v1/auth/signin").send({})).status).toBe(400);
    }
    const res = await request(app).post("/api/v1/auth/signin").send({ email: "a@b.c" });
    expect(res.status).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("does not count me, signout or ws-ticket", async () => {
    const app = buildTestApp({ authRateLimiter: createAuthRateLimiter({ limit: 1 }) });
    const cookie = await cookieFor("u1");
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post("/api/v1/auth/ws-ticket").set("Cookie", cookie)).status).toBe(
        200,
      );
      expect((await request(app).post("/api/v1/auth/signout")).status).toBe(204);
    }
    expect((await request(app).post("/api/v1/auth/signin").send({})).status).toBe(400);
  });

  it("does not limit /health", async () => {
    const app = tinyApp();
    for (let i = 0; i < 5; i++) {
      expect((await request(app).get("/api/v1/health")).status).toBe(200);
    }
  });

  it("the browser can read Retry-After (exposed through CORS)", async () => {
    const res = await request(tinyApp()).get("/api/v1/health").set("Origin", WEB_ORIGIN);
    expect(res.headers["access-control-expose-headers"]).toMatch(/Retry-After/i);
  });
});

describe("client IP behind a reverse proxy (TRUST_PROXY)", () => {
  const signin = (app: Express, forwardedFor: string) =>
    request(app).post("/api/v1/auth/signin").set("X-Forwarded-For", forwardedFor).send({});

  it("off by default: X-Forwarded-For cannot change the rate limit key", async () => {
    const app = tinyApp();
    expect((await signin(app, "203.0.113.1")).status).not.toBe(429);
    expect((await signin(app, "203.0.113.2")).status).not.toBe(429);
    expect((await signin(app, "203.0.113.3")).status).toBe(429);
  });

  it("with one proxy hop, each client address the proxy reports gets its own budget", async () => {
    const app = buildTestApp({
      authRateLimiter: createAuthRateLimiter({ limit: 2 }),
      trustProxy: 1,
    });
    expect((await signin(app, "203.0.113.1")).status).not.toBe(429);
    expect((await signin(app, "203.0.113.1")).status).not.toBe(429);
    expect((await signin(app, "203.0.113.1")).status).toBe(429);
    expect((await signin(app, "203.0.113.2")).status).not.toBe(429);
  });
});

describe("auth backstop (every /auth path, per IP)", () => {
  it("counts unknown /auth/... paths too", async () => {
    const app = buildTestApp({ authBackstopRateLimiter: createAuthRateLimiter({ limit: 2 }) });
    await request(app).get("/api/v1/auth/a");
    await request(app).get("/api/v1/auth/b/c");
    expect((await request(app).get("/api/v1/auth/whatever")).status).toBe(429);
  });

  it("defaults to 300 per minute per IP", async () => {
    const app = buildTestApp();
    for (let i = 0; i < 300; i++) {
      expect((await request(app).get("/api/v1/auth/nope")).status).toBe(404);
    }
    expect((await request(app).get("/api/v1/auth/nope")).status).toBe(429);
  }, 20_000);
});

describe("ws-ticket rate limit (per user)", () => {
  it("50 users behind one IP all get tickets, also reconnecting a few times each", async () => {
    const app = buildTestApp();
    const cookies = await Promise.all(Array.from({ length: 50 }, (_, i) => cookieFor(`user-${i}`)));
    for (let round = 0; round < 3; round++) {
      for (const cookie of cookies) {
        const res = await request(app).post("/api/v1/auth/ws-ticket").set("Cookie", cookie);
        expect(res.status).toBe(200);
        expect(typeof res.body.ticket).toBe("string");
      }
    }
  }, 20_000);

  it("one user hammering is limited at 60 per minute, with Retry-After; others are not", async () => {
    const app = buildTestApp();
    const cookie = await cookieFor("hammer");
    for (let i = 0; i < 60; i++) {
      expect((await request(app).post("/api/v1/auth/ws-ticket").set("Cookie", cookie)).status).toBe(
        200,
      );
    }
    const res = await request(app).post("/api/v1/auth/ws-ticket").set("Cookie", cookie);
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
    const other = await request(app)
      .post("/api/v1/auth/ws-ticket")
      .set("Cookie", await cookieFor("someone-else"));
    expect(other.status).toBe(200);
  });

  it("no session: 401 before the per-user limit (the IP backstop still applies)", async () => {
    const app = buildTestApp({ wsTicketRateLimiter: createUserRateLimiter({ limit: 1 }) });
    for (let i = 0; i < 3; i++) {
      expect((await request(app).post("/api/v1/auth/ws-ticket")).status).toBe(401);
    }
  });
});

describe("me and signout rate limit (per user)", () => {
  it("is keyed per session user", async () => {
    // No database in unit tests (me reads it): signout shows the keying; the default is below.
    const app = buildTestApp({ sessionRateLimiter: createSessionRateLimiter({ limit: 2 }) });
    const a = await cookieFor("a");
    const b = await cookieFor("b");
    for (let i = 0; i < 2; i++) {
      expect((await request(app).post("/api/v1/auth/signout").set("Cookie", a)).status).toBe(204);
    }
    expect((await request(app).post("/api/v1/auth/signout").set("Cookie", a)).status).toBe(429);
    expect((await request(app).post("/api/v1/auth/signout").set("Cookie", b)).status).toBe(204);
  });

  it("signout without a valid session is keyed by IP", async () => {
    const app = buildTestApp({ sessionRateLimiter: createSessionRateLimiter({ limit: 2 }) });
    for (let i = 0; i < 2; i++) {
      expect((await request(app).post("/api/v1/auth/signout")).status).toBe(204);
    }
    expect((await request(app).post("/api/v1/auth/signout")).status).toBe(429);
  });

  it("defaults to 120 per minute", async () => {
    const app = buildTestApp();
    const cookie = await cookieFor("u1");
    for (let i = 0; i < 120; i++) {
      expect((await request(app).post("/api/v1/auth/signout").set("Cookie", cookie)).status).toBe(
        204,
      );
    }
    expect((await request(app).post("/api/v1/auth/signout").set("Cookie", cookie)).status).toBe(
      429,
    );
  }, 20_000);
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
    expect((await request(app).post("/api/v1/auth/signin").send({})).status).toBe(400);
    expect((await request(app).post(path).send({})).status).toBe(429);
  });
});
