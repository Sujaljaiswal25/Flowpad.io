import {
  signinBodySchema,
  signupBodySchema,
  type SigninBody,
  type SignupBody,
  type UserResponse,
  type WsTicketResponse,
} from "@repo/common";
import { Router, type RequestHandler } from "express";
import { AppError } from "../../platform/app-error.js";
import type { Jwt } from "../../platform/auth/jwt.js";
import { clearSessionCookie, setSessionCookie } from "../../platform/auth/session-cookie.js";
import { createSessionRateLimiter, createUserRateLimiter } from "../../platform/http/rate-limit.js";
import {
  authUser,
  createOptionalAuth,
  createRequireAuth,
} from "../../platform/auth/require-auth.js";
import { validate } from "../../platform/http/validate.js";
import type { AuthService } from "./authService.js";

type AuthRouterDeps = {
  authService: AuthService;
  jwt: Jwt;
  secureCookies: boolean;
  /** Per user, after requireAuth: 60 tickets per minute (reconnects, many tabs). */
  wsTicketRateLimiter?: RequestHandler;
  /** me and signout: 120 per minute per session user (signout without one: per IP). */
  sessionRateLimiter?: RequestHandler;
};

export function createAuthRouter({
  authService,
  jwt,
  secureCookies,
  wsTicketRateLimiter = createUserRateLimiter({ limit: 60 }),
  sessionRateLimiter = createSessionRateLimiter(),
}: AuthRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwt, secureCookies);
  const optionalAuth = createOptionalAuth(jwt);

  const startSession = async (res: Parameters<typeof setSessionCookie>[0], userId: string) =>
    setSessionCookie(res, await jwt.signSession(userId), secureCookies);

  router.post("/signup", validate(signupBodySchema, "body"), async (req, res) => {
    const user = await authService.signup(req.body as SignupBody);
    await startSession(res, user.id);
    const body: UserResponse = { user };
    res.status(201).json(body);
  });

  router.post("/signin", validate(signinBodySchema, "body"), async (req, res) => {
    const user = await authService.signin(req.body as SigninBody);
    await startSession(res, user.id);
    const body: UserResponse = { user };
    res.json(body);
  });

  // No session needed: an expired cookie must still be removable.
  router.post("/signout", optionalAuth, sessionRateLimiter, (_req, res) => {
    clearSessionCookie(res, secureCookies);
    res.status(204).end();
  });

  // The one place a session is checked against the database (LLD 5.2).
  router.get("/me", requireAuth, sessionRateLimiter, async (req, res) => {
    const user = await authService.findUser(authUser(req).id);
    if (!user) {
      clearSessionCookie(res, secureCookies);
      throw new AppError("UNAUTHENTICATED", 401, "Please sign in.");
    }
    const body: UserResponse = { user };
    res.json(body);
  });

  // Per user, not per IP: many users behind one NAT reconnect at once (LLD 6.7).
  router.post("/ws-ticket", requireAuth, wsTicketRateLimiter, async (req, res) => {
    const body: WsTicketResponse = { ticket: await jwt.signWsTicket(authUser(req).id) };
    res.json(body);
  });

  return router;
}
