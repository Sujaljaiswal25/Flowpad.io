import { specToElements } from "@repo/common/diagram-layout";
import type { PrismaClient } from "@repo/db";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type RequestHandler, type Router } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import type { GeminiClient } from "./ai/geminiClient.js";
import { createJwt } from "./lib/jwt.js";
import { redactRequest } from "./lib/logger.js";
import type { WsNotifier } from "./lib/ws-notifier.js";
import { createErrorHandler } from "./middleware/error-handler.js";
import { noStore } from "./middleware/no-store.js";
import { notFound } from "./middleware/not-found.js";
import { originCheck } from "./middleware/origin-check.js";
import {
  createAuthRateLimiter,
  createSessionRateLimiter,
  createShareJoinRateLimiter,
  createUserRateLimiter,
} from "./middleware/rate-limit.js";
import { createRequireAuth } from "./middleware/require-auth.js";
import { createAiRouter } from "./routes/ai.js";
import { createAiGenerateRouter } from "./routes/aiGenerate.js";
import { createAuthRouter } from "./routes/auth.js";
import { createCanvasesRouter } from "./routes/canvases.js";
import { createMembersRouter } from "./routes/members.js";
import { healthRouter } from "./routes/health.js";
import { createShareRouter } from "./routes/share.js";
import { createShareLinksRouter } from "./routes/shareLinks.js";
import { createAiService, type AiLayout } from "./services/aiService.js";
import { createCanvasService } from "./services/canvasService.js";
import { createMembersService } from "./services/membersService.js";
import { createShareLinkService } from "./services/shareLinkService.js";
import { createUsageService } from "./services/usageService.js";

export type AppOptions = {
  /** WEB_ORIGIN from config; normalized here with `new URL(...).origin`. */
  webOrigin: string;
  logger: Logger;
  prisma: PrismaClient;
  /** JWT_SECRET (at least 32 characters). */
  jwtSecret: string;
  /** Secure cookies: true when NODE_ENV is production. */
  secureCookies: boolean;
  /** Tells the WS server about member changes and deleted canvases (after each commit). */
  wsNotifier: WsNotifier;
  /** AI_DAILY_LIMIT: AI prompts per user per UTC day. */
  aiDailyLimit: number;
  /** Prompt -> DiagramSpec. Without GEMINI_API_KEY its calls throw AI_UNAVAILABLE. */
  geminiClient: GeminiClient;
  /** DiagramSpec -> elements: specToElements by default. Tests swap it. */
  aiLayout?: AiLayout;
  /** signup and signin: 10 requests per minute per IP by default. Tests pass a tiny one. */
  authRateLimiter?: RequestHandler;
  /** Every /auth path: a 300 per minute per IP backstop by default. */
  authBackstopRateLimiter?: RequestHandler;
  /** POST /auth/ws-ticket: 60 per minute per user by default. */
  wsTicketRateLimiter?: RequestHandler;
  /** GET /auth/me and POST /auth/signout: 120 per minute per user by default. */
  sessionRateLimiter?: RequestHandler;
  /** Defaults to 10 thumbnail uploads per minute per user. */
  thumbnailRateLimiter?: RequestHandler;
  /** Defaults to 30 requests per minute per IP on /share/*. */
  shareJoinRateLimiter?: RequestHandler;
  /** Defaults to 20 share link creates or resets per minute per user. */
  shareLinkRateLimiter?: RequestHandler;
  /** Defaults to 10 AI generate calls per minute per user. */
  aiGenerateRateLimiter?: RequestHandler;
  /** The server clock (share link expiry, the AI daily counter's UTC day). Tests pin it. */
  now?: () => Date;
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
  wsNotifier,
  aiDailyLimit,
  geminiClient,
  aiLayout = specToElements,
  authRateLimiter = createAuthRateLimiter(),
  authBackstopRateLimiter = createAuthRateLimiter({ limit: 300 }),
  wsTicketRateLimiter = createUserRateLimiter({ limit: 60 }),
  sessionRateLimiter = createSessionRateLimiter(),
  thumbnailRateLimiter = createUserRateLimiter(),
  shareJoinRateLimiter = createShareJoinRateLimiter(),
  shareLinkRateLimiter = createUserRateLimiter({ limit: 20 }),
  aiGenerateRateLimiter = createUserRateLimiter(),
  now = () => new Date(),
  testRoutes,
}: AppOptions): Express {
  const origin = new URL(webOrigin).origin;
  const jwt = createJwt(jwtSecret);
  const requireAuth = createRequireAuth(jwt, secureCookies);
  const canvasService = createCanvasService(prisma);
  const membersService = createMembersService(prisma);
  const shareLinkService = createShareLinkService(prisma, { webOrigin: origin, now });
  const usageService = createUsageService(prisma, { limit: aiDailyLimit, now, logger });
  const aiService = createAiService({ usageService, geminiClient, layout: aiLayout, logger });
  const app = express();

  // TODO(hosting): off, so req.ip is the socket address and X-Forwarded-For cannot change
  // the rate limit key. Set it to the proxy hop count once hosting is decided (LLD 10).
  app.set("trust proxy", false);

  // The request serializer redacts the share token in /share/:token/join (CLAUDE.md rule 19).
  app.use(pinoHttp({ logger, serializers: { req: redactRequest } }));
  app.use(helmet());
  app.use(
    cors({
      origin: (requestOrigin, cb) => cb(null, requestOrigin === origin),
      credentials: true,
      // The WS adapter waits as long as a 429 says (LLD 6.7).
      exposedHeaders: ["Retry-After"],
    }),
  );
  app.use(originCheck(origin));
  // Strict per IP only where passwords are guessed; ws-ticket, me and signout are limited
  // per user in the router (50 users behind one NAT must all reconnect), with a per-IP
  // backstop over every /auth path.
  app.use("/api/v1/auth", noStore, authBackstopRateLimiter);
  app.use(["/api/v1/auth/signup", "/api/v1/auth/signin"], authRateLimiter);
  app.use("/api/v1/share", noStore, shareJoinRateLimiter);
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  app.use("/api/v1", healthRouter);
  app.use(
    "/api/v1/auth",
    createAuthRouter({ prisma, jwt, secureCookies, wsTicketRateLimiter, sessionRateLimiter }),
  );
  app.use("/api/v1/share", createShareRouter({ shareLinkService, requireAuth }));
  // Before the canvases router, so these paths do not run its requireAuth as well.
  app.use(
    "/api/v1/canvases/:id/share-links",
    noStore,
    createShareLinksRouter({
      shareLinkService,
      findRole: canvasService.findRole,
      requireAuth,
      shareLinkRateLimiter,
      now,
    }),
  );
  app.use(
    "/api/v1/canvases/:id/members",
    createMembersRouter({
      membersService,
      findRole: canvasService.findRole,
      requireAuth,
      wsNotifier,
    }),
  );
  app.use(
    "/api/v1/canvases/:id/ai",
    noStore,
    createAiGenerateRouter({
      aiService,
      findRole: canvasService.findRole,
      requireAuth,
      aiGenerateRateLimiter,
    }),
  );
  app.use(
    "/api/v1/canvases",
    createCanvasesRouter({ canvasService, requireAuth, thumbnailRateLimiter, wsNotifier }),
  );
  app.use("/api/v1/ai", noStore, createAiRouter({ usageService, requireAuth }));
  if (testRoutes) app.use("/api/v1", testRoutes);

  app.use(notFound);
  app.use(createErrorHandler(logger));
  return app;
}
