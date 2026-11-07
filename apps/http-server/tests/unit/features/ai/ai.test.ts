import request from "supertest";
import { describe, expect, it } from "vitest";
import { buildTestApp } from "../../../fixtures/test-app.js";

// Unit tests without a database. The usage route against PostgreSQL is in ai.int.test.ts.

describe("GET /ai/usage", () => {
  it("needs a session and is no-store even on 401", async () => {
    const res = await request(buildTestApp()).get("/api/v1/ai/usage");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("POST /canvases/:id/ai/generate", () => {
  it("needs a session and is no-store even on 401", async () => {
    const res = await request(buildTestApp())
      .post("/api/v1/canvases/clabc123/ai/generate")
      .send({ prompt: "a flow" });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});
