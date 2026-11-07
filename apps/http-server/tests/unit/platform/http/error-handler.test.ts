import type { NextFunction, Request, Response } from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../../../src/platform/app-error.js";
import { createLogger } from "../../../../src/platform/logger.js";
import { buildTestApp, captureLogger, testRouter } from "../../../fixtures/test-app.js";
import { createErrorHandler } from "../../../../src/platform/http/error-handler.js";

const throwing = (error: unknown) =>
  testRouter("get", "/boom", () => {
    throw error;
  });

describe("error handler", () => {
  it("returns the AppError shape with details", async () => {
    const app = buildTestApp({
      routes: throwing(new AppError("FORBIDDEN", 403, "Nope", { reason: "role" })),
    });
    const res = await request(app).get("/api/v1/test/boom");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: { code: "FORBIDDEN", message: "Nope", details: { reason: "role" } },
    });
  });

  it("omits details when there are none", async () => {
    const app = buildTestApp({ routes: throwing(new AppError("NOT_FOUND", 404, "Gone")) });
    const res = await request(app).get("/api/v1/test/boom");
    expect(res.body).toEqual({ error: { code: "NOT_FOUND", message: "Gone" } });
  });

  it("handles rejected async handlers (Express 5)", async () => {
    const routes = testRouter("get", "/async", async () => {
      await Promise.resolve();
      throw new AppError("UNAUTHENTICATED", 401, "Sign in");
    });
    const res = await request(buildTestApp({ routes })).get("/api/v1/test/async");
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("turns unknown errors into a generic INTERNAL, logs them, never leaks message or stack", async () => {
    const { logger, lines } = captureLogger();
    const app = buildTestApp({ logger, routes: throwing(new Error("db password=hunter2")) });
    const res = await request(app).get("/api/v1/test/boom");
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: "INTERNAL", message: "Something went wrong." } });
    expect(res.text).not.toContain("hunter2");
    expect(res.text).not.toContain("error-handler.test");
    expect(lines.some((line) => line.includes("Unhandled error"))).toBe(true);
  });

  it("logs Prisma errors by name and code only (their messages can hold query values)", async () => {
    const { logger, lines } = captureLogger();
    const prismaError = Object.assign(
      new Error('Invalid `prisma.user.create()` invocation: { passwordHash: "$argon2id$leak" }'),
      { name: "PrismaClientValidationError", clientVersion: "7.10.0" },
    );
    const app = buildTestApp({ logger, routes: throwing(prismaError) });
    const res = await request(app).get("/api/v1/test/boom");
    expect(res.status).toBe(500);
    const log = lines.join("\n");
    expect(log).toContain("PrismaClientValidationError");
    expect(log).not.toContain("leak");
  });

  it("turns non-Error throws into INTERNAL", async () => {
    for (const thrown of ["a string", { message: "secret object" }, 42]) {
      const app = buildTestApp({ routes: throwing(thrown) });
      const res = await request(app).get("/api/v1/test/boom");
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: { code: "INTERNAL", message: "Something went wrong." } });
    }
  });

  it("maps a malformed JSON body to VALIDATION_ERROR", async () => {
    const routes = testRouter("post", "/json", (_req, res) => {
      res.json({ ok: true });
    });
    const res = await request(buildTestApp({ routes }))
      .post("/api/v1/test/json")
      .set("Content-Type", "application/json")
      .send("{not json");
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("maps a body over 1 MB to PAYLOAD_TOO_LARGE", async () => {
    const routes = testRouter("post", "/json", (_req, res) => {
      res.json({ ok: true });
    });
    const res = await request(buildTestApp({ routes }))
      .post("/api/v1/test/json")
      .send({ big: "x".repeat(1024 * 1024) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("passes the error to Express when headers were already sent", () => {
    const handler = createErrorHandler(createLogger({ level: "silent" }));
    const next = vi.fn();
    const json = vi.fn();
    const error = new Error("late");
    handler(
      error,
      {} as Request,
      { headersSent: true, status: vi.fn(), json } as unknown as Response,
      next as NextFunction,
    );
    expect(next).toHaveBeenCalledWith(error);
    expect(json).not.toHaveBeenCalled();
  });
});
