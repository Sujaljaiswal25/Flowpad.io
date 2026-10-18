import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type RequestHandler, type Router } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { createErrorHandler } from "./middleware/error-handler.js";
import { notFound } from "./middleware/not-found.js";
import { originCheck } from "./middleware/origin-check.js";
import { createAuthRateLimiter } from "./middleware/rate-limit.js";
import { healthRouter } from "./routes/health.js";

export type AppOptions = {
  /** WEB_ORIGIN from config; normalized here with `new URL(...).origin`. */
  webOrigin: string;
  logger: Logger;
  /** Defaults to 10 requests per minute per IP. Tests pass a tiny one. */
  authRateLimiter?: RequestHandler;
  /** Extra routes under /api/v1, mounted before the 404 handler (tests only). */
  testRoutes?: Router;
};

/** Builds the app without listening, so tests can use it with supertest. */
export function createApp({
  webOrigin,
  logger,
  authRateLimiter = createAuthRateLimiter(),
  testRoutes,
}: AppOptions): Express {
  const origin = new URL(webOrigin).origin;
  const app = express();

  // TODO(hosting): off, so req.ip is the socket address and X-Forwarded-For cannot change
  // the rate limit key. Set it to the proxy hop count once hosting is decided (LLD 10).
  app.set("trust proxy", false);

  app.use(pinoHttp({ logger }));
  app.use(helmet());
  app.use(
    cors({ origin: (requestOrigin, cb) => cb(null, requestOrigin === origin), credentials: true }),
  );
  app.use(originCheck(origin));
  app.use("/api/v1/auth", authRateLimiter);
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use("/api/v1", healthRouter);
  if (testRoutes) app.use("/api/v1", testRoutes);

  app.use(notFound);
  app.use(createErrorHandler(logger));
  return app;
}
