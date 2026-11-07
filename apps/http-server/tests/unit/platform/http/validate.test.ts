import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { buildTestApp, testRouter } from "../../../fixtures/test-app.js";
import { validate, validatedQuery } from "../../../../src/platform/http/validate.js";

const bodySchema = z.object({ email: z.email(), password: z.string().min(8) });

function bodyApp() {
  const received: unknown[] = [];
  const routes = testRouter("post", "/signup", validate(bodySchema, "body"), (req, res) => {
    received.push(req.body);
    res.json({ ok: true });
  });
  return { app: buildTestApp({ routes }), received };
}

describe("validate", () => {
  it("passes the parsed body to the handler (unknown keys stripped)", async () => {
    const { app, received } = bodyApp();
    const res = await request(app)
      .post("/api/v1/test/signup")
      .send({ email: "a@b.co", password: "longenough", extra: 1 });
    expect(res.status).toBe(200);
    expect(received).toEqual([{ email: "a@b.co", password: "longenough" }]);
  });

  it("returns VALIDATION_ERROR with path and message only, never submitted values", async () => {
    const { app, received } = bodyApp();
    const res = await request(app)
      .post("/api/v1/test/signup")
      .send({ email: "a@b.co", password: "tiny7!x" });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(res.body.error.details.issues).toEqual([
      { path: "password", message: expect.any(String) },
    ]);
    expect(res.text).not.toContain("tiny7!x");
    expect(received).toEqual([]);
  });

  it("enforces JSON implicitly: a text/plain body is VALIDATION_ERROR and changes nothing", async () => {
    const { app, received } = bodyApp();
    const res = await request(app)
      .post("/api/v1/test/signup")
      .set("Content-Type", "text/plain")
      .send(JSON.stringify({ email: "a@b.co", password: "longenough" }));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(received).toEqual([]);
  });

  it("validates params", async () => {
    const routes = testRouter(
      "get",
      "/items/:id",
      validate(z.object({ id: z.uuid() }), "params"),
      (req, res) => {
        res.json({ id: req.params.id });
      },
    );
    const app = buildTestApp({ routes });
    const bad = await request(app).get("/api/v1/test/items/nope");
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.issues[0].path).toBe("id");

    const id = "4b0c4f3e-8f0a-4c43-9f43-1f6d4b2a9c11";
    const good = await request(app).get(`/api/v1/test/items/${id}`);
    expect(good.body).toEqual({ id });
  });

  it("validates query into res.locals (req.query is read-only in Express 5)", async () => {
    const querySchema = z.object({ limit: z.coerce.number().int().max(50) });
    const routes = testRouter("get", "/list", validate(querySchema, "query"), (_req, res) => {
      res.json(validatedQuery<typeof querySchema>(res));
    });
    const app = buildTestApp({ routes });
    expect((await request(app).get("/api/v1/test/list?limit=10")).body).toEqual({ limit: 10 });
    const bad = await request(app).get("/api/v1/test/list?limit=99");
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.issues[0].path).toBe("limit");
  });
});
