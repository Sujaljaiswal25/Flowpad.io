import { getPrisma } from "@repo/db";
import { createApp } from "../../app.js";
import { createAuthRateLimiter } from "../../middleware/rate-limit.js";
import { captureLogger, TEST_JWT_SECRET, WEB_ORIGIN } from "../test-app.js";
import { testDatabaseUrl } from "./test-env.js";

export const integrationDatabaseUrl = testDatabaseUrl();
export const integrationPrisma = getPrisma(integrationDatabaseUrl);

/** The real app against the test database, with captured logs and a roomy rate limit. */
export function buildIntegrationApp() {
  const { logger, lines } = captureLogger();
  const app = createApp({
    webOrigin: WEB_ORIGIN,
    logger,
    prisma: integrationPrisma,
    jwtSecret: TEST_JWT_SECRET,
    secureCookies: false,
    authRateLimiter: createAuthRateLimiter({ limit: 1000 }),
  });
  return { app, logLines: lines };
}
