import type { RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { AppError } from "../app-error.js";
import { authUser } from "../auth/require-auth.js";

type AuthRateLimitOptions = { limit?: number; windowMs?: number };

/**
 * IP rate limit (LLD 5.1, 10): 10 requests per minute by default, used for signup and
 * signin (password guessing). With `limit: 300` it is the backstop over every /auth path.
 * Sends Retry-After and RATE_LIMITED. The store is in memory: it resets on restart and is
 * not shared between instances. Keys on req.ip, so it depends on "trust proxy" (app.ts).
 */
export function createAuthRateLimiter({
  limit = 10,
  windowMs = 60_000,
}: AuthRateLimitOptions = {}): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError("RATE_LIMITED", 429, "Too many requests. Try again later."));
    },
  });
}

/**
 * IP rate limit for /share/* (the join route): 30 requests per minute by default, its own
 * budget (not shared with /auth). Runs before requireAuth, like the auth limit.
 */
export function createShareJoinRateLimiter({
  limit = 30,
  windowMs = 60_000,
}: AuthRateLimitOptions = {}): RequestHandler {
  return createAuthRateLimiter({ limit, windowMs });
}

/**
 * Per-user limit for a write route behind requireAuth (keyed on the user id, not the IP):
 * PUT /canvases/:id/thumbnail (10 per minute, the default) and creating or resetting share
 * links (20 per minute). In memory, like the IP limit.
 */
export function createUserRateLimiter({
  limit = 10,
  windowMs = 60_000,
}: AuthRateLimitOptions = {}): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => authUser(req).id,
    handler: (_req, _res, next) => {
      next(new AppError("RATE_LIMITED", 429, "Too many requests. Try again later."));
    },
  });
}

/**
 * Per-session limit for GET /auth/me and POST /auth/signout (120 per minute by default):
 * keyed on the session's user when the cookie is valid (createOptionalAuth or requireAuth
 * ran first), else on the IP (signout needs no session).
 */
export function createSessionRateLimiter({
  limit = 120,
  windowMs = 60_000,
}: AuthRateLimitOptions = {}): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) =>
      req.user ? `user:${req.user.id}` : `ip:${ipKeyGenerator(req.ip ?? "")}`,
    handler: (_req, _res, next) => {
      next(new AppError("RATE_LIMITED", 429, "Too many requests. Try again later."));
    },
  });
}
