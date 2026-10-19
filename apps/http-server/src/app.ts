import type { PrismaClient } from "@repo/db";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type RequestHandler, type Router } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { createJwt } from "./lib/jwt.js";
import { createErrorHandler } from "./middleware/error-handler.js";
import { noStore } from "./middleware/no-store.js";
import { notFound } from "./middleware/not-found.js";
import { originCheck } from "./middleware/origin-check.js";
import { createAuthRateLimiter, createUserRateLimiter } from "./middleware/rate-limit.js";
import { createRequireAuth } from "./middleware/require-auth.js";
import { createAuthRouter } from "./routes/auth.js";
import { createCanvasesRouter } from "./routes/canvases.js";
import { healthRouter } from "./routes/health.js";
import { createCanvasService } from "./services/canvasService.js";

export type AppOptions = {
  /** WEB_ORIGIN from config; normalized here with `new URL(...).origin`. */
  webOrigin: string;
  logger: Logger;
  prisma: PrismaClient;
  /** JWT_SECRET (at least 32 characters). */
  jwtSecret: string;
  /** Secure cookies: true when NODE_ENV is production. */
  secureCookies: boolean;
  /** Defaults to 10 requests per minute per IP. Tests pass a tiny one. */
  authRateLimiter?: RequestHandler;
  /** Defaults to 10 thumbnail uploads per minute per user. */
  thumbnailRateLimiter?: RequestHandler;
  /** Extra routes under /api/v1, mounted before the 404 handler (tests only). */
  testRoutes?: Router;
};

/** Builds the app without listening, so tests can use it with supertest. */
export function createApp({
  webOrigin,
  logger,
  prisma,
  jwtSecret,
  secureCookies,
  authRateLimiter = createAuthRateLimiter(),
  thumbnailRateLimiter = createUserRateLimiter(),
  testRoutes,
}: AppOptions): Express {
  const origin = new URL(webOrigin).origin;
  const jwt = createJwt(jwtSecret);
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
  app.use("/api/v1/auth", noStore, authRateLimiter);
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use("/api/v1", healthRouter);
  app.use("/api/v1/auth", createAuthRouter({ prisma, jwt, secureCookies }));
  app.use(
    "/api/v1/canvases",
    createCanvasesRouter({
      canvasService: createCanvasService(prisma),
      requireAuth: createRequireAuth(jwt, secureCookies),
      thumbnailRateLimiter,
    }),
  );
  if (testRoutes) app.use("/api/v1", testRoutes);

  app.use(notFound);
  app.use(createErrorHandler(logger));
  return app;
}
