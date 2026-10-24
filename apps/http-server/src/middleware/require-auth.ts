import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/app-error.js";
import type { Jwt } from "../lib/jwt.js";
import { clearSessionCookie, SESSION_COOKIE } from "../lib/session-cookie.js";

export type AuthUser = { id: string };

declare global {
  // Express's request type is only reachable through its global namespace under pnpm.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireAuth. */
      user?: AuthUser;
    }
  }
}

export const unauthenticated = () => new AppError("UNAUTHENTICATED", 401, "Please sign in.");

/**
 * Reads the session cookie, verifies it and sets `req.user = { id }`. Does not hit the
 * database: GET /auth/me is the one place a session is checked against the users table.
 * A cookie that is present but invalid or expired is cleared, so the web proxy (which only
 * checks that the cookie exists) cannot loop between /signin and /dashboard.
 */
export function createRequireAuth(jwt: Jwt, secureCookies: boolean): RequestHandler {
  return async (req, res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const session = typeof token === "string" ? await jwt.verifySession(token) : null;
    if (!session) {
      if (token !== undefined) clearSessionCookie(res, secureCookies);
      next(unauthenticated());
      return;
    }
    req.user = { id: session.userId };
    next();
  };
}

/** The signed-in user in a handler behind requireAuth. */
export function authUser(req: Request): AuthUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}

/** Sets `req.user` when the session cookie is valid; never refuses (signout's rate key). */
export function createOptionalAuth(jwt: Jwt): RequestHandler {
  return async (req, _res, next) => {
    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const session = typeof token === "string" ? await jwt.verifySession(token) : null;
    if (session) req.user = { id: session.userId };
    next();
  };
}
