import type { RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import { AppError } from "../lib/app-error.js";
import { authUser } from "./require-auth.js";

type AuthRateLimitOptions = { limit?: number; windowMs?: number };

/**
 * IP rate limit for /auth/* (LLD 5.1): 10 requests per minute by default. Sends
 * Retry-After and RATE_LIMITED. The store is in memory: it resets on restart and is not
 * shared between instances. Keys on req.ip, so it depends on "trust proxy" (see app.ts).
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
