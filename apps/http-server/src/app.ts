import { specToElements } from "@repo/common/diagram-layout";
import type { PrismaClient } from "@repo/db";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type RequestHandler, type Router } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import type { GeminiClient } from "./features/ai/geminiClient.js";
import { createJwt } from "./platform/auth/jwt.js";
import { redactRequest } from "./platform/logger.js";
import type { WsNotifier } from "./platform/ws-notifier.js";
import { createErrorHandler } from "./platform/http/error-handler.js";
import { noStore } from "./platform/http/no-store.js";
import { notFound } from "./platform/http/not-found.js";
import { originCheck } from "./platform/http/origin-check.js";
import {
  createAuthRateLimiter,
  createSessionRateLimiter,
  createShareJoinRateLimiter,
  createUserRateLimiter,
} from "./platform/http/rate-limit.js";
import { createFindRole } from "./platform/auth/membership.js";
import { createRequireAuth } from "./platform/auth/require-auth.js";
import { createAiRouter } from "./features/ai/ai.js";
import { createAiGenerateRouter } from "./features/ai/aiGenerate.js";
import { createAuthRouter } from "./features/auth/auth.js";
import { createCanvasesRouter } from "./features/canvases/canvases.js";
import { createMembersRouter } from "./features/members/members.js";
import { healthRouter } from "./features/health/health.js";
import { createShareRouter } from "./features/sharing/share.js";
import { createShareLinksRouter } from "./features/sharing/shareLinks.js";
import { createAiService, type AiLayout } from "./features/ai/aiService.js";
import { createAuthService } from "./features/auth/authService.js";
import { createCanvasService } from "./features/canvases/canvasService.js";
import { createMembersService } from "./features/members/membersService.js";
import { createShareLinkService } from "./features/sharing/shareLinkService.js";
import { createUsageService } from "./features/ai/usageService.js";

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
  /**
   * TRUST_PROXY: how many reverse proxies sit in front of the server (Caddy in deploy/ is 1),
   * so req.ip, the per-IP rate limit key, is the client's address. Undefined: off.
   */
  trustProxy?: number;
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
  trustProxy,
  now = () => new Date(),
  testRoutes,
}: AppOptions): Express {
  const origin = new URL(webOrigin).origin;
  const jwt = createJwt(jwtSecret);
  const requireAuth = createRequireAuth(jwt, secureCookies);
  const findRole = createFindRole(prisma);
  const authService = createAuthService(prisma);
  const canvasService = createCanvasService(prisma);
  const membersService = createMembersService(prisma, { wsNotifier });
  const shareLinkService = createShareLinkService(prisma, { webOrigin: origin, now });
  const usageService = createUsageService(prisma, { limit: aiDailyLimit, now, logger });
  const aiService = createAiService({ usageService, geminiClient, layout: aiLayout, logger });
  const app = express();

  // LLD 5.1: off unless TRUST_PROXY is set, so without a proxy req.ip is the socket address
  // and X-Forwarded-For cannot change the rate limit key. Behind a proxy: its hop count.
  app.set("trust proxy", trustProxy ?? false);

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
    createAuthRouter({ authService, jwt, secureCookies, wsTicketRateLimiter, sessionRateLimiter }),
  );
  app.use("/api/v1/share", createShareRouter({ shareLinkService, requireAuth }));
  // Before the canvases router, so these paths do not run its requireAuth as well.
  app.use(
    "/api/v1/canvases/:id/share-links",
    noStore,
    createShareLinksRouter({
      shareLinkService,
      findRole,
      requireAuth,
      shareLinkRateLimiter,
      now,
    }),
  );
  app.use(
    "/api/v1/canvases/:id/members",
    createMembersRouter({ membersService, findRole, requireAuth }),
  );
  app.use(
    "/api/v1/canvases/:id/ai",
    noStore,
    createAiGenerateRouter({
      aiService,
      findRole,
      requireAuth,
      aiGenerateRateLimiter,
    }),
  );
  app.use(
    "/api/v1/canvases",
    createCanvasesRouter({
      canvasService,
      findRole,
      requireAuth,
      thumbnailRateLimiter,
      wsNotifier,
    }),
  );
  app.use("/api/v1/ai", noStore, createAiRouter({ usageService, requireAuth }));
  if (testRoutes) app.use("/api/v1", testRoutes);

  app.use(notFound);
  app.use(createErrorHandler(logger));
  return app;
}
