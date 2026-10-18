import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp, captureLogger, testRouter } from "../test/test-app.js";

describe("request logging", () => {
  it("never logs cookies, authorization, set-cookie or request bodies", async () => {
    const { logger, lines } = captureLogger();
    const routes = testRouter("post", "/signin", (_req, res) => {
      res.cookie("token", "set-cookie-secret-jwt").json({ ok: true });
    });
    const app = buildTestApp({ logger, routes });
    await request(app)
      .post("/api/v1/test/signin")
      .set("Cookie", "token=cookie-secret-jwt")
      .set("Authorization", "Bearer auth-secret")
      .send({ email: "a@b.co", password: "body-password-secret" });

    expect(lines.length).toBeGreaterThan(0);
    const log = lines.join("\n");
    expect(log).toContain("/api/v1/test/signin");
    for (const secret of [
      "cookie-secret-jwt",
      "set-cookie-secret-jwt",
      "auth-secret",
      "body-password-secret",
    ]) {
      expect(log).not.toContain(secret);
    }
  });

  it("redacts password and token fields in logged objects", () => {
    const { logger, lines } = captureLogger();
    logger.info({ password: "p-secret", token: "t-secret", user: { password: "nested" } }, "x");
    expect(lines.join("")).not.toMatch(/p-secret|t-secret|nested/);
  });
});
