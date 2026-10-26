import request from "supertest";
import { describe, expect, it } from "vitest";
import { createAuthRateLimiter } from "../../platform/http/rate-limit.js";
import { buildTestApp } from "../../test/test-app.js";
import { isEmailTakenError } from "./auth.js";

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

describe("isEmailTakenError", () => {
  const known = (meta: unknown, code = "P2002") =>
    Object.assign(new Error("x"), { name: "PrismaClientKnownRequestError", code, meta });

  it("matches P2002 on the email constraint (driver adapter shape)", () => {
    const meta = {
      driverAdapterError: { cause: { constraint: { index: "User_email_key" } } },
      modelName: "User",
    };
    expect(isEmailTakenError(known(meta))).toBe(true);
  });

  it("matches P2002 with target fields (classic shape)", () => {
    expect(isEmailTakenError(known({ target: ["email"] }))).toBe(true);
  });

  it("does not match other constraints, other codes or other errors", () => {
    expect(
      isEmailTakenError(
        known({ driverAdapterError: { cause: { constraint: { index: "User_pkey" } } } }),
      ),
    ).toBe(false);
    expect(isEmailTakenError(known({ target: ["email"] }, "P2003"))).toBe(false);
    expect(isEmailTakenError(new Error("P2002 email"))).toBe(false);
    expect(isEmailTakenError("P2002")).toBe(false);
  });
});
