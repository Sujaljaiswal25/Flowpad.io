import {
  aiGenerateResponseSchema,
  AI_MESSAGES,
  type CanvasElement,
  type DiagramSpec,
} from "@repo/common";
import { specToElements } from "@repo/common/diagram-layout";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createGeminiClient,
  type GeminiClient,
  type GeminiSdk,
} from "../../../../src/features/ai/geminiClient.js";
import { AppError } from "../../../../src/platform/app-error.js";
import { createUserRateLimiter } from "../../../../src/platform/http/rate-limit.js";
import type { AiLayout } from "../../../../src/features/ai/aiService.js";
import { createUsageService } from "../../../../src/features/ai/usageService.js";
import { buildIntegrationApp, integrationPrisma } from "../../../fixtures/integration/context.js";
import { captureLogger } from "../../../fixtures/test-app.js";

// POST /canvases/:id/ai/generate (task 5.4) against the test database, with a fake Gemini
// client (or the real client over a fake SDK) and a swappable layout.

const NOW = new Date("2026-10-24T18:30:00.000Z");
const now = () => NOW;
const PROMPT = "PURPLE-PROMPT-SECRET: user signs in, then sees the dashboard";
const LABEL = "ZEBRA-LABEL";
const SPEC: DiagramSpec = {
  direction: "TB",
  nodes: [
    { id: "a", label: `${LABEL} sign in`, shape: "rectangle" },
    { id: "b", label: "Valid?", shape: "diamond" },
    { id: "c", label: "Dashboard", shape: "ellipse" },
  ],
  edges: [
    { from: "a", to: "b" },
    { from: "b", to: "c", label: `${LABEL} yes` },
  ],
};

// One app for the file; each test swaps what Gemini and the layout do.
let gemini: GeminiClient;
let layout: AiLayout;
let geminiCalls = 0;
const fake = (generate: GeminiClient["generateDiagram"]): GeminiClient => ({
  generateDiagram: generate,
});
const throwing = (error: unknown) =>
  fake(async () => {
    throw error;
  });

const { logger, lines } = captureLogger("debug");
const appOptions = {
  now,
  logger,
  geminiClient: fake((prompt) => {
    geminiCalls += 1;
    return gemini.generateDiagram(prompt);
  }),
  aiLayout: (spec: DiagramSpec) => layout(spec),
  aiGenerateRateLimiter: createUserRateLimiter({ limit: 1000 }),
};
const { app } = buildIntegrationApp(appOptions);
const usageService = createUsageService(integrationPrisma, { limit: 15, now, logger });

beforeEach(() => {
  gemini = fake(async () => SPEC);
  layout = specToElements;
  geminiCalls = 0;
});

// No log line, from any test, ever holds the prompt or the model output (rules 23, 25).
// Cleared after each check, so a leak fails only the test that caused it.
afterEach(() => {
  const log = lines.join("\n");
  lines.length = 0;
  expect(log).not.toContain("PURPLE-PROMPT-SECRET");
  expect(log).not.toContain(LABEL);
});

let counter = 0;
async function signedIn(name: string, onApp = app) {
  const agent = request.agent(onApp);
  const res = await agent
    .post("/api/v1/auth/signup")
    .send({ name, email: `ai-gen-${++counter}@x.co`, password: "password-123" });
  expect(res.status).toBe(201);
  return { agent, userId: (res.body.user as { id: string }).id };
}

async function ownerWithCanvas(onApp = app) {
  const owner = await signedIn("Olive", onApp);
  const created = await owner.agent.post("/api/v1/canvases").send({ title: "AI" });
  return { ...owner, canvasId: (created.body.canvas as { id: string }).id };
}

async function joinAs(owner: request.Agent, canvasId: string, role: "EDITOR" | "VIEWER") {
  const member = await signedIn(role);
  const link = await owner.post(`/api/v1/canvases/${canvasId}/share-links`).send({ role });
  const join = await member.agent.post(`/api/v1/share/${link.body.token as string}/join`);
  expect(join.status).toBe(200);
  return member;
}

const generatePath = (canvasId: string) => `/api/v1/canvases/${canvasId}/ai/generate`;
const generate = (agent: request.Agent, canvasId: string, prompt: unknown = PROMPT) =>
  agent.post(generatePath(canvasId)).send({ prompt });
const usedToday = async (agent: request.Agent) =>
  (await agent.get("/api/v1/ai/usage")).body.used as number;

describe("POST /canvases/:id/ai/generate: success", () => {
  it("returns valid elements with bound arrows and usage.used = 1, no-store, nothing saved", async () => {
    const { agent, canvasId } = await ownerWithCanvas();
    const res = await generate(agent, canvasId);

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const body = aiGenerateResponseSchema.parse(res.body);
    expect(body.usage).toEqual({ used: 1, limit: 15 });
    const shapes = body.elements.filter((e) => e.type !== "arrow");
    const arrows = body.elements.filter((e) => e.type === "arrow");
    expect(shapes).toHaveLength(3);
    expect(arrows).toHaveLength(2);
    const shapeIds = new Set(shapes.map((s) => s.id));
    for (const arrow of arrows) {
      expect(shapeIds.has(arrow.startBinding?.elementId ?? "")).toBe(true);
      expect(shapeIds.has(arrow.endBinding?.elementId ?? "")).toBe(true);
    }
    expect(await usedToday(agent)).toBe(1);

    // The server never writes elements (rule 14): the client inserts them (task 5.6).
    const canvas = await integrationPrisma.canvas.findUniqueOrThrow({ where: { id: canvasId } });
    expect(canvas.elements).toEqual([]);
  });

  it("an editor may generate too", async () => {
    const { agent, canvasId } = await ownerWithCanvas();
    const editor = await joinAs(agent, canvasId, "EDITOR");
    expect((await generate(editor.agent, canvasId)).status).toBe(200);
  });

  it("logs the generate request (so the no-secrets check is not vacuous)", async () => {
    const { agent, canvasId } = await ownerWithCanvas();
    lines.length = 0;
    await generate(agent, canvasId);
    expect(lines.some((line) => line.includes("/ai/generate"))).toBe(true);
  });
});

describe("POST /canvases/:id/ai/generate: access and validation", () => {
  it("viewer 403, non-member 404, no cookie 401; none of them reserve or call Gemini", async () => {
    const { agent, canvasId } = await ownerWithCanvas();
    const viewer = await joinAs(agent, canvasId, "VIEWER");
    const stranger = await signedIn("Stan");

    const viewerRes = await generate(viewer.agent, canvasId);
    expect([viewerRes.status, viewerRes.body.error.code]).toEqual([403, "FORBIDDEN"]);
    const strangerRes = await generate(stranger.agent, canvasId);
    expect([strangerRes.status, strangerRes.body.error.code]).toEqual([404, "NOT_FOUND"]);
    const guest = await request(app).post(generatePath(canvasId)).send({ prompt: PROMPT });
    expect([guest.status, guest.body.error.code]).toEqual([401, "UNAUTHENTICATED"]);

    expect(geminiCalls).toBe(0);
    expect(await usedToday(viewer.agent)).toBe(0);
    expect(await usedToday(stranger.agent)).toBe(0);
  });

  it("an empty, blank or 501-character prompt is 400 without echoing it", async () => {
    const { agent, canvasId } = await ownerWithCanvas();
    const long = `PURPLE-PROMPT-SECRET ${"x".repeat(480)}`;
    expect(long.length).toBe(501);
    for (const prompt of ["", "   ", long, null, 42]) {
      const res = await generate(agent, canvasId, prompt);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("VALIDATION_ERROR");
      expect(JSON.stringify(res.body)).not.toContain("PURPLE-PROMPT-SECRET");
    }
    expect(geminiCalls).toBe(0);
    expect(await usedToday(agent)).toBe(0);
  });
});

describe("POST /canvases/:id/ai/generate: daily limit", () => {
  it("the 16th call is 429 DAILY_LIMIT_REACHED with the exact message, and never calls Gemini", async () => {
    const { agent, canvasId } = await ownerWithCanvas();
    for (let i = 1; i <= 15; i += 1) {
      const res = await generate(agent, canvasId);
      expect(res.status).toBe(200);
      expect(res.body.usage.used).toBe(i);
    }
    geminiCalls = 0;

    const res = await generate(agent, canvasId);
    expect(res.status).toBe(429);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toEqual({
      error: {
        code: "DAILY_LIMIT_REACHED",
        message: "You have reached your daily limit.",
        details: { used: 15, limit: 15, resetsAt: "2026-10-25T00:00:00.000Z" },
      },
    });
    // The slot is reserved BEFORE Gemini: over the limit, Gemini is never asked.
    expect(geminiCalls).toBe(0);
    expect(await usedToday(agent)).toBe(15);
  });

  it("two concurrent calls at 14/15: one succeeds, one gets 429, ending at 15", async () => {
    const { agent, userId, canvasId } = await ownerWithCanvas();
    for (let i = 0; i < 14; i += 1) await usageService.reserve(userId);
    gemini = fake(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return SPEC;
    });

    const results = await Promise.all([generate(agent, canvasId), generate(agent, canvasId)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(geminiCalls).toBe(1);
    expect(await usedToday(agent)).toBe(15);
  });
});

describe("POST /canvases/:id/ai/generate: every failure refunds the slot", () => {
  /** Runs one failing call on a user with 3 slots used: usage must stay at 3. */
  async function failingCall() {
    const { agent, userId, canvasId } = await ownerWithCanvas();
    for (let i = 0; i < 3; i += 1) await usageService.reserve(userId);
    const res = await generate(agent, canvasId);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(JSON.stringify(res.body)).not.toContain("PURPLE-PROMPT-SECRET");
    expect(JSON.stringify(res.body)).not.toContain(LABEL);
    expect(await usedToday(agent)).toBe(3);
    return res;
  }

  const failed = { code: "AI_FAILED", message: AI_MESSAGES.failed };

  it("Gemini throws AI_BUSY: 503, refunded", async () => {
    gemini = throwing(new AppError("AI_BUSY", 503, AI_MESSAGES.busy));
    const res = await failingCall();
    expect([res.status, res.body.error.code]).toEqual([503, "AI_BUSY"]);
  });

  it("Gemini throws a plain Error: 502 AI_FAILED, refunded", async () => {
    gemini = fake(async (prompt) => {
      throw new Error(`socket hang up ${prompt}`);
    });
    const res = await failingCall();
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual(failed);
  });

  it("an AppError whose message holds the prompt: 502 AI_FAILED, prompt in no body or log", async () => {
    gemini = fake(async (prompt) => {
      throw new AppError("INTERNAL", 500, `could not handle ${prompt}`, { prompt });
    });
    const res = await failingCall();
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual(failed);
    // The afterEach check covers every log line, pino-http's included.
  });

  it("invalid output twice (real client, fake SDK): 502 AI_FAILED, refunded", async () => {
    const sdk: GeminiSdk = {
      models: { generateContent: async () => ({ text: `{"nodes":"${LABEL}"}` }) },
    };
    gemini = createGeminiClient({ apiKey: "k", model: "m", logger, createSdk: () => sdk });
    const res = await failingCall();
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual(failed);
  });

  it("timeout (real client, fake SDK that never answers): 502 AI_FAILED, refunded", async () => {
    const sdk: GeminiSdk = {
      models: {
        generateContent: (params) =>
          new Promise((_resolve, reject) => {
            params.config?.abortSignal?.addEventListener("abort", () =>
              reject(new Error("aborted")),
            );
          }),
      },
    };
    gemini = createGeminiClient({
      apiKey: "k",
      model: "m",
      logger,
      createSdk: () => sdk,
      timeoutMs: 50,
    });
    const res = await failingCall();
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual(failed);
  });

  it("no GEMINI_API_KEY (as index.ts builds it): 503 AI_UNAVAILABLE, refunded", async () => {
    gemini = createGeminiClient({ apiKey: undefined, model: "m", logger });
    const res = await failingCall();
    expect(res.status).toBe(503);
    expect(res.body.error).toEqual({ code: "AI_UNAVAILABLE", message: AI_MESSAGES.unavailable });
  });

  it("layout throws: 502 AI_FAILED, refunded", async () => {
    layout = () => {
      throw new Error(`dagre failed on ${LABEL}`);
    };
    const res = await failingCall();
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual(failed);
  });

  it("layout returns an invalid element: 502 AI_FAILED, refunded", async () => {
    layout = (spec) => {
      const [first, ...rest] = specToElements(spec);
      return [{ ...first, x: Number.POSITIVE_INFINITY } as CanvasElement, ...rest];
    };
    const res = await failingCall();
    expect(res.status).toBe(502);
    expect(res.body.error).toEqual(failed);
  });
});

describe("POST /canvases/:id/ai/generate: per-user rate limit", () => {
  it("the 11th call in a minute is 429 RATE_LIMITED and reserves nothing", async () => {
    const { app: limited } = buildIntegrationApp({
      ...appOptions,
      aiGenerateRateLimiter: undefined,
    });
    const { agent, canvasId } = await ownerWithCanvas(limited);
    for (let i = 0; i < 10; i += 1) {
      expect((await generate(agent, canvasId)).status).toBe(200);
    }
    const res = await generate(agent, canvasId);
    expect([res.status, res.body.error.code]).toEqual([429, "RATE_LIMITED"]);
    expect(await usedToday(agent)).toBe(10);
  });
});
