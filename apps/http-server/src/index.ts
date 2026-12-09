import { getPrisma } from "@repo/db";
import { createGeminiClient } from "./features/ai/geminiClient.js";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { createLogger } from "./platform/logger.js";
import { createWsNotifier } from "./platform/ws-notifier.js";

const logger = createLogger();

const prisma = getPrisma(config.DATABASE_URL);

const app = createApp({
  webOrigin: config.WEB_ORIGIN,
  logger,
  prisma,
  jwtSecret: config.JWT_SECRET,
  secureCookies: config.NODE_ENV === "production",
  aiDailyLimit: config.AI_DAILY_LIMIT,
  trustProxy: config.TRUST_PROXY,
  // Starts without GEMINI_API_KEY: every generate call then answers 503 AI_UNAVAILABLE.
  geminiClient: createGeminiClient({
    apiKey: config.GEMINI_API_KEY,
    model: config.GEMINI_MODEL,
    logger,
  }),
  wsNotifier: createWsNotifier({
    baseUrl: config.WS_INTERNAL_URL,
    secret: config.INTERNAL_SECRET,
    logger,
  }),
});

const server = app.listen(config.HTTP_PORT, () => {
  logger.info({ port: config.HTTP_PORT }, "http-server listening");
});

function shutdown(signal: NodeJS.Signals) {
  logger.info({ signal }, "http-server shutting down");
  server.close((error) => {
    if (error) {
      logger.error({ err: error }, "http-server close failed");
      process.exitCode = 1;
    }
    void prisma.$disconnect();
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
