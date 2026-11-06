import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../fixtures/test-app.js";

describe("not found", () => {
  it("returns NOT_FOUND for unknown routes", async () => {
    const res = await request(buildTestApp()).get("/api/v1/nope");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "Not found." } });
  });

  it("returns NOT_FOUND for a known path with the wrong method", async () => {
    const res = await request(buildTestApp()).post("/api/v1/health").send({});
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
  });

  it("keeps GET /api/v1/health", async () => {
    const res = await request(buildTestApp()).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });
});
