import {
  signinBodySchema,
  signupBodySchema,
  type SigninBody,
  type SignupBody,
  type UserResponse,
  type WsTicketResponse,
} from "@repo/common";
import type { PrismaClient } from "@repo/db";
import { Router, type RequestHandler } from "express";
import { AppError } from "../../platform/app-error.js";
import type { Jwt } from "../../platform/auth/jwt.js";
import { hashPassword, verifyDummyPassword, verifyPassword } from "./password.js";
import { clearSessionCookie, setSessionCookie } from "../../platform/auth/session-cookie.js";
import { createSessionRateLimiter, createUserRateLimiter } from "../../platform/http/rate-limit.js";
import {
  authUser,
  createOptionalAuth,
  createRequireAuth,
} from "../../platform/auth/require-auth.js";
import { validate } from "../../platform/http/validate.js";

type AuthRouterDeps = {
  prisma: PrismaClient;
  jwt: Jwt;
  secureCookies: boolean;
  /** Per user, after requireAuth: 60 tickets per minute (reconnects, many tabs). */
  wsTicketRateLimiter?: RequestHandler;
  /** me and signout: 120 per minute per session user (signout without one: per IP). */
  sessionRateLimiter?: RequestHandler;
};

/** Never select passwordHash into a response. */
const PUBLIC_USER = { id: true, name: true, email: true, avatar: true } as const;

const EMAIL_UNIQUE_INDEX = "User_email_key";

/**
 * True only for Prisma's unique violation (P2002) on User.email. With the pg driver
 * adapter the constraint is in meta.driverAdapterError; without it, in meta.target.
 */
export function isEmailTakenError(error: unknown): boolean {
  if (!(error instanceof Error) || error.name !== "PrismaClientKnownRequestError") return false;
  const { code, meta } = error as Error & { code?: unknown; meta?: Record<string, unknown> };
  if (code !== "P2002") return false;
  const target = meta?.["target"];
  if (Array.isArray(target) && target.includes("email")) return true;
  const adapterError = meta?.["driverAdapterError"] as
    { cause?: { constraint?: { index?: unknown; fields?: unknown } } } | undefined;
  const constraint = adapterError?.cause?.constraint;
  return (
    constraint?.index === EMAIL_UNIQUE_INDEX ||
    (Array.isArray(constraint?.fields) && constraint.fields.includes("email"))
  );
}

export function createAuthRouter({
  prisma,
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
    const { name, email, password } = req.body as SignupBody;
    const passwordHash = await hashPassword(password);
    // No "exists?" query first: the unique index decides, which also covers two signups
    // racing for the same email.
    const user = await prisma.user
      .create({ data: { name, email, passwordHash }, select: PUBLIC_USER })
      .catch((error: unknown) => {
        if (isEmailTakenError(error)) {
          throw new AppError("EMAIL_TAKEN", 409, "An account with this email already exists.");
        }
        throw error;
      });
    await startSession(res, user.id);
    const body: UserResponse = { user };
    res.status(201).json(body);
  });

  router.post("/signin", validate(signinBodySchema, "body"), async (req, res) => {
    const { email, password } = req.body as SigninBody;
    const found = await prisma.user.findUnique({
      where: { email },
      select: { ...PUBLIC_USER, passwordHash: true },
    });
    // Unknown email still pays for one argon2 verify, so timing does not reveal it.
    const ok = found
      ? await verifyPassword(found.passwordHash, password)
      : await verifyDummyPassword(password);
    if (!found || !ok) throw new AppError("UNAUTHENTICATED", 401, "Invalid email or password");
    const { id, name, avatar } = found;
    await startSession(res, id);
    const body: UserResponse = { user: { id, name, email: found.email, avatar } };
    res.json(body);
  });

  // No session needed: an expired cookie must still be removable.
  router.post("/signout", optionalAuth, sessionRateLimiter, (_req, res) => {
    clearSessionCookie(res, secureCookies);
    res.status(204).end();
  });

  // The one place a session is checked against the database (LLD 5.2).
  router.get("/me", requireAuth, sessionRateLimiter, async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: authUser(req).id },
      select: PUBLIC_USER,
    });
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
