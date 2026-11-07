import request from "supertest";
import { describe, expect, it } from "vitest";
import { createJwt, SESSION_TTL_SECONDS } from "../../../../src/platform/auth/jwt.js";
import { buildIntegrationApp, integrationPrisma } from "../../../fixtures/integration/context.js";
import { TEST_JWT_SECRET } from "../../../fixtures/test-app.js";

// Against the real test database (pnpm test:integration). Each test uses its own email.

const signup = (app: Parameters<typeof request>[0], email: string, password = "password-123") =>
  request(app).post("/api/v1/auth/signup").send({ name: "Ada", email, password });

const sessionCookie = (res: request.Response) =>
  (res.headers["set-cookie"] as unknown as string[] | undefined)?.find((c) =>
    c.startsWith("token="),
  );

describe("auth routes (integration)", () => {
  it("signs up, sets the session cookie and returns the user from /me", async () => {
    const { app } = buildIntegrationApp();
    const agent = request.agent(app);
    const res = await agent
      .post("/api/v1/auth/signup")
      .send({ name: " Ada ", email: " Ada@Example.com ", password: "password-123" });
    expect(res.status).toBe(201);
    expect(res.body.user).toEqual({
      id: expect.any(String),
      name: "Ada",
      email: "ada@example.com",
      avatar: null,
    });
    expect(res.text).not.toContain("argon2");
    expect(sessionCookie(res)).toMatch(/HttpOnly/);

    const me = await agent.get("/api/v1/auth/me");
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ user: res.body.user });

    const stored = await integrationPrisma.user.findUniqueOrThrow({
      where: { id: res.body.user.id },
    });
    expect(stored.passwordHash.startsWith("$argon2id$")).toBe(true);
  });

  it("rejects a duplicate email, case-insensitively, with EMAIL_TAKEN", async () => {
    const { app } = buildIntegrationApp();
    expect((await signup(app, "A@B.com")).status).toBe(201);
    const res = await signup(app, "a@b.com");
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("EMAIL_TAKEN");
    expect(sessionCookie(res)).toBeUndefined();
  });

  it("handles two signups racing for the same email (one 201, one 409)", async () => {
    const { app } = buildIntegrationApp();
    const results = await Promise.all([signup(app, "race@x.co"), signup(app, "race@x.co")]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it("signs in with the right password", async () => {
    const { app } = buildIntegrationApp();
    await signup(app, "signin@x.co");
    const res = await request(app)
      .post("/api/v1/auth/signin")
      .send({ email: "SIGNIN@x.co", password: "password-123" });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe("signin@x.co");
    expect(sessionCookie(res)).toBeDefined();
  });

  it("gives the same generic 401 for a wrong password and an unknown email", async () => {
    const { app } = buildIntegrationApp();
    await signup(app, "wrong@x.co");
    const wrong = await request(app)
      .post("/api/v1/auth/signin")
      .send({ email: "wrong@x.co", password: "not-the-password" });
    const unknown = await request(app)
      .post("/api/v1/auth/signin")
      .send({ email: "nobody@x.co", password: "not-the-password" });
    for (const res of [wrong, unknown]) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: "UNAUTHENTICATED", message: "Invalid email or password" },
      });
      expect(sessionCookie(res)).toBeUndefined();
    }
  });

  it("signs out: clears the cookie, then /me is 401", async () => {
    const { app } = buildIntegrationApp();
    const agent = request.agent(app);
    await agent
      .post("/api/v1/auth/signup")
      .send({ name: "Ada", email: "out@x.co", password: "password-123" });
    const out = await agent.post("/api/v1/auth/signout");
    expect(out.status).toBe(204);
    expect(sessionCookie(out)).toMatch(/^token=;/);
    expect((await agent.get("/api/v1/auth/me")).status).toBe(401);
  });

  it("rejects an expired session token", async () => {
    const { app } = buildIntegrationApp();
    const user = (await signup(app, "expired@x.co")).body.user as { id: string };
    const longAgo = Date.now() - (SESSION_TTL_SECONDS + 60) * 1000;
    const token = await createJwt(TEST_JWT_SECRET, () => new Date(longAgo)).signSession(user.id);
    const res = await request(app).get("/api/v1/auth/me").set("Cookie", `token=${token}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("returns 401 and clears the cookie when the user no longer exists", async () => {
    const { app } = buildIntegrationApp();
    const user = (await signup(app, "gone@x.co")).body.user as { id: string };
    const token = await createJwt(TEST_JWT_SECRET).signSession(user.id);
    await integrationPrisma.user.delete({ where: { id: user.id } });
    const res = await request(app).get("/api/v1/auth/me").set("Cookie", `token=${token}`);
    expect(res.status).toBe(401);
    expect(sessionCookie(res)).toMatch(/^token=;/);
  });

  it("issues a ws ticket only with a session", async () => {
    const { app } = buildIntegrationApp();
    expect((await request(app).post("/api/v1/auth/ws-ticket")).status).toBe(401);

    const agent = request.agent(app);
    const user = (
      await agent
        .post("/api/v1/auth/signup")
        .send({ name: "Ada", email: "ticket@x.co", password: "password-123" })
    ).body.user as { id: string };
    const res = await agent.post("/api/v1/auth/ws-ticket");
    expect(res.status).toBe(200);
    const claims = await createJwt(TEST_JWT_SECRET).verifyWsTicket(res.body.ticket);
    expect(claims?.userId).toBe(user.id);
  });

  it("never logs the submitted password or the session token, even when signup fails", async () => {
    const { app, logLines } = buildIntegrationApp();
    const ok = await signup(app, "logs@x.co", "first-secret-pw");
    const duplicate = await signup(app, "logs@x.co", "second-secret-pw");
    const invalid = await signup(app, "not-an-email", "third-secret-pw");
    expect([ok.status, duplicate.status, invalid.status]).toEqual([201, 409, 400]);

    const log = logLines.join("\n");
    expect(log).toContain("/api/v1/auth/signup");
    for (const secret of ["first-secret-pw", "second-secret-pw", "third-secret-pw"]) {
      expect(log).not.toContain(secret);
    }
    const token = sessionCookie(ok)?.split(";")[0]?.slice("token=".length) ?? "";
    expect(token.length).toBeGreaterThan(20);
    expect(log).not.toContain(token);
  });
});
