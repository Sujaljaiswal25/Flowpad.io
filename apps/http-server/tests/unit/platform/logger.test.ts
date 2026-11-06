import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp, captureLogger, testRouter } from "../../fixtures/test-app.js";
import { redactUrl } from "../../../src/platform/logger.js";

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

  it("redacts prompt fields and a request body logged by hand (safety net, rule 25)", () => {
    const { logger, lines } = captureLogger();
    logger.info({ prompt: "top-prompt", ai: { prompt: "nested-prompt" } }, "x");
    logger.info({ req: { body: { prompt: "body-prompt", note: "body-note" } } }, "y");
    expect(lines.join("")).not.toMatch(/top-prompt|nested-prompt|body-prompt|body-note/);
  });
});

describe("share token redaction", () => {
  const token = "Secr3t-Share_Token-abcdefghijklmnopqrstuvwx";

  it("redactUrl removes everything after /share/ (path and query), any case or encoding", () => {
    expect(redactUrl(`/api/v1/share/${token}/join`)).toBe("/api/v1/share/[REDACTED]");
    expect(redactUrl(`/api/v1/share/${token}/join?x=1`)).toBe("/api/v1/share/[REDACTED]");
    expect(redactUrl(`/api/v1/SHARE/${token}/join`)).toBe("/api/v1/SHARE/[REDACTED]");
    expect(redactUrl(`/api/v1/share%2F${token}`)).toBe("/api/v1/share/[REDACTED]");
    expect(redactUrl(`/api/v1/share%2f${token}`)).toBe("/api/v1/share/[REDACTED]");
    expect(redactUrl("/api/v1/canvases/c1/share-links")).toBe("/api/v1/canvases/c1/share-links");
    expect(redactUrl("/api/v1/health?x=1")).toBe("/api/v1/health?x=1");
  });

  it("never logs the token of /share/:token/join (401, 404 and query variants)", async () => {
    const { logger, lines } = captureLogger();
    const app = buildTestApp({ logger });
    await request(app).post(`/api/v1/share/${token}/join`).send({});
    await request(app).post(`/api/v1/share/${token}/join?again=${token}`).send({});
    await request(app).get(`/api/v1/Share/${token}/join`);
    await request(app).post(`/api/v1/share/${token}/unknown`).send({});

    expect(lines.length).toBeGreaterThanOrEqual(4);
    const log = lines.join("\n");
    expect(log).toContain("/api/v1/share/[REDACTED]");
    expect(log).not.toContain(token);
  });

  it("keeps the token out of the error log of a failing request too", async () => {
    const { logger, lines } = captureLogger();
    const routes = testRouter("post", "/share/:token/boom", () => {
      throw new Error("boom");
    });
    const app = buildTestApp({ logger, routes });
    const res = await request(app).post(`/api/v1/test/share/${token}/boom`).send({});
    expect(res.status).toBe(500);
    const log = lines.join("\n");
    expect(log).toContain("Unhandled error");
    expect(log).not.toContain(token);
  });
});
