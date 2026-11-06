import { Writable } from "node:stream";
import { AI_MESSAGES } from "@repo/common";
import type { PrismaClient } from "@repo/db";
import { Router, type RequestHandler } from "express";
import type { Level } from "pino";
import type { GeminiClient } from "../../src/features/ai/geminiClient.js";
import { createApp, type AppOptions } from "../../src/app.js";
import { AppError } from "../../src/platform/app-error.js";
import { createLogger } from "../../src/platform/logger.js";
import { noopWsNotifier } from "../../src/platform/ws-notifier.js";

// Test helpers: build the app with no env, no database and no listening socket.

export const WEB_ORIGIN = "http://localhost:3000";
export const TEST_JWT_SECRET = "test-secret-test-secret-test-secret";

/** Unit tests have no database: any Prisma call fails loudly. */
const noDatabase = new Proxy({} as PrismaClient, {
  get(_target, property) {
    throw new Error(`Unit tests must not use the database (prisma.${String(property)})`);
  },
});

/** The default test Gemini client: AI is off, like a server without GEMINI_API_KEY. */
export const unavailableGeminiClient: GeminiClient = {
  generateDiagram: async () => {
    throw new AppError("AI_UNAVAILABLE", 503, AI_MESSAGES.unavailable);
  },
};

/** A logger that writes JSON lines into `lines` instead of stdout. */
export function captureLogger(level: Level = "info") {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { logger: createLogger({ level, destination: stream }), lines };
}

export function buildTestApp(options: Partial<AppOptions> & { routes?: Router } = {}) {
  const { routes, ...rest } = options;
  return createApp({
    webOrigin: WEB_ORIGIN,
    logger: createLogger({ level: "silent" }),
    prisma: noDatabase,
    jwtSecret: TEST_JWT_SECRET,
    secureCookies: false,
    wsNotifier: noopWsNotifier,
    aiDailyLimit: 15,
    geminiClient: unavailableGeminiClient,
    testRoutes: routes,
    ...rest,
  });
}

/** A router with one route under /api/v1/test. */
export function testRouter(
  method: "get" | "post",
  path: string,
  ...handlers: RequestHandler[]
): Router {
  const router = Router();
  router[method](`/test${path}`, ...handlers);
  return router;
}
