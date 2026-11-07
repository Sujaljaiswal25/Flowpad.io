import { aiUsageResponseSchema } from "@repo/common";
import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createUsageService } from "../../../../src/features/ai/usageService.js";
import { buildIntegrationApp, integrationPrisma } from "../../../fixtures/integration/context.js";
import { captureLogger } from "../../../fixtures/test-app.js";

// GET /ai/usage and the DAILY_LIMIT_REACHED response (task 5.3) against the test database.

const NOW = new Date("2026-10-24T18:30:00.000Z");
const now = () => NOW;

/**
 * A test-only route that reserves a slot, so the error from inside $transaction goes
 * through the real error handler (the generate route that reserves is task 5.5).
 */
const { logger } = captureLogger();
const usageService = createUsageService(integrationPrisma, { limit: 15, now, logger });
const testRoutes = Router();
testRoutes.post("/test/reserve/:userId", async (req, res) => {
  res.json(await usageService.reserve(req.params["userId"] ?? ""));
});

const { app } = buildIntegrationApp({ now, aiDailyLimit: 15, testRoutes });

async function signedIn(email: string) {
  const agent = request.agent(app);
  const res = await agent
    .post("/api/v1/auth/signup")
    .send({ name: "Ada", email, password: "password-123" });
  expect(res.status).toBe(201);
  return { agent, userId: (res.body.user as { id: string }).id };
}

describe("GET /api/v1/ai/usage (integration)", () => {
  it("returns used, limit and the next 00:00 UTC, no-store", async () => {
    const { agent, userId } = await signedIn("ai-usage@x.co");

    const first = await agent.get("/api/v1/ai/usage");
    expect(first.status).toBe(200);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(aiUsageResponseSchema.parse(first.body)).toEqual({
      used: 0,
      limit: 15,
      resetsAt: "2026-10-25T00:00:00.000Z",
    });

    await usageService.reserve(userId);
    await usageService.reserve(userId);
    const after = await agent.get("/api/v1/ai/usage");
    expect(after.body).toEqual({ used: 2, limit: 15, resetsAt: "2026-10-25T00:00:00.000Z" });
  });

  it("is 401 without a session", async () => {
    const res = await request(app).get("/api/v1/ai/usage");
    expect(res.status).toBe(401);
  });
});

describe("DAILY_LIMIT_REACHED through the error handler (integration)", () => {
  it("is a 429 with the exact message and details, thrown from inside the transaction", async () => {
    const { agent, userId } = await signedIn("ai-limit@x.co");
    for (let i = 0; i < 15; i += 1) {
      expect((await request(app).post(`/api/v1/test/reserve/${userId}`)).status).toBe(200);
    }

    const res = await request(app).post(`/api/v1/test/reserve/${userId}`);
    expect(res.status).toBe(429);
    expect(res.body).toEqual({
      error: {
        code: "DAILY_LIMIT_REACHED",
        message: "You have reached your daily limit.",
        details: { used: 15, limit: 15, resetsAt: "2026-10-25T00:00:00.000Z" },
      },
    });
    expect(res.headers["retry-after"]).toBeUndefined();

    const usage = await agent.get("/api/v1/ai/usage");
    expect(usage.body.used).toBe(15);
  });

  it("a deleted user is a 401, never a 500", async () => {
    const { userId } = await signedIn("ai-gone@x.co");
    await integrationPrisma.user.delete({ where: { id: userId } });

    const res = await request(app).post(`/api/v1/test/reserve/${userId}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });
});
