import { getPrisma } from "@repo/db";
import { createApp, type AppOptions } from "../../../src/app.js";
import {
  createAuthRateLimiter,
  createShareJoinRateLimiter,
  createUserRateLimiter,
} from "../../../src/platform/http/rate-limit.js";
import { noopWsNotifier } from "../../../src/platform/ws-notifier.js";
import {
  captureLogger,
  TEST_JWT_SECRET,
  unavailableGeminiClient,
  WEB_ORIGIN,
} from "../test-app.js";
import { testDatabaseUrl } from "./test-env.js";

export const integrationDatabaseUrl = testDatabaseUrl();
export const integrationPrisma = getPrisma(integrationDatabaseUrl);

/**
 * The real app against the test database, with captured logs and roomy IP rate limits
 * (every test shares one IP), a roomy AI generate limit and AI off by default. `overrides` pins the clock or swaps a limiter.
 */
export function buildIntegrationApp(overrides: Partial<AppOptions> = {}) {
  const { logger, lines } = captureLogger();
  const app = createApp({
    webOrigin: WEB_ORIGIN,
    logger,
    prisma: integrationPrisma,
    jwtSecret: TEST_JWT_SECRET,
    secureCookies: false,
    wsNotifier: noopWsNotifier,
    aiDailyLimit: 15,
    geminiClient: unavailableGeminiClient,
    authRateLimiter: createAuthRateLimiter({ limit: 1000 }),
    authBackstopRateLimiter: createAuthRateLimiter({ limit: 5000 }),
    shareJoinRateLimiter: createShareJoinRateLimiter({ limit: 1000 }),
    aiGenerateRateLimiter: createUserRateLimiter({ limit: 1000 }),
    ...overrides,
  });
  return { app, logLines: lines };
}
