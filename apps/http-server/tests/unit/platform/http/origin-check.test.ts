import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp, testRouter, WEB_ORIGIN } from "../../../fixtures/test-app.js";

function appWithPost() {
  const calls: number[] = [];
  const routes = testRouter("post", "/action", (_req, res) => {
    calls.push(1);
    res.json({ ok: true });
  });
  return { app: buildTestApp({ routes }), calls };
}

describe("origin check", () => {
  it("allows a POST from WEB_ORIGIN", async () => {
    const { app } = appWithPost();
    const res = await request(app).post("/api/v1/test/action").set("Origin", WEB_ORIGIN).send({});
    expect(res.status).toBe(200);
  });

  it("rejects a POST from another origin with FORBIDDEN and does not run the handler", async () => {
    const { app, calls } = appWithPost();
    const res = await request(app)
      .post("/api/v1/test/action")
      .set("Origin", "https://evil.example")
      .send({});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("FORBIDDEN");
    expect(calls).toEqual([]);
  });

  it("rejects Origin: null", async () => {
    const { app } = appWithPost();
    const res = await request(app).post("/api/v1/test/action").set("Origin", "null").send({});
    expect(res.status).toBe(403);
  });

  it("allows a POST with no Origin header (non-browser tools)", async () => {
    const { app } = appWithPost();
    const res = await request(app).post("/api/v1/test/action").send({});
    expect(res.status).toBe(200);
  });

  it("does not check GET requests", async () => {
    const res = await request(buildTestApp())
      .get("/api/v1/health")
      .set("Origin", "https://evil.example");
    expect(res.status).toBe(200);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("normalizes WEB_ORIGIN (trailing slash, default port)", async () => {
    const routes = testRouter("post", "/action", (_req, res) => {
      res.json({ ok: true });
    });
    const app = buildTestApp({ routes, webOrigin: "https://app.example:443/" });
    const res = await request(app)
      .post("/api/v1/test/action")
      .set("Origin", "https://app.example")
      .send({});
    expect(res.status).toBe(200);
  });
});

describe("CORS", () => {
  const preflight = (origin: string) =>
    request(buildTestApp())
      .options("/api/v1/auth/signin")
      .set("Origin", origin)
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type");

  it("answers a preflight from WEB_ORIGIN with credentials", async () => {
    const res = await preflight(WEB_ORIGIN);
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(WEB_ORIGIN);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it("sends no allow headers to a preflight from another origin", async () => {
    const res = await preflight("https://evil.example");
    const allowHeaders = Object.keys(res.headers).filter((name) =>
      name.startsWith("access-control-allow"),
    );
    expect(allowHeaders).toEqual([]);
  });
});
