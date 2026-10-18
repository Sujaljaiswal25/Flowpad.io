import request from "supertest";
import { describe, expect, it } from "vitest";
import { createJwt } from "../lib/jwt.js";
import { buildTestApp, testRouter, TEST_JWT_SECRET } from "../test/test-app.js";
import { createRequireAuth } from "./require-auth.js";

const jwt = createJwt(TEST_JWT_SECRET);

function app() {
  const routes = testRouter("get", "/private", createRequireAuth(jwt), (req, res) => {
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
});
