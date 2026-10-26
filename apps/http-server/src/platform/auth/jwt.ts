import { randomUUID } from "node:crypto";
import {
  JWT_ALGORITHM,
  JWT_CLAIM,
  JWT_CLOCK_TOLERANCE_SECONDS,
  JWT_MIN_SECRET_LENGTH,
  WS_TICKET_TTL_SECONDS as SHARED_WS_TICKET_TTL_SECONDS,
  WS_TICKET_TYPE,
} from "@repo/common";
import { jwtVerify, SignJWT, type JWTPayload } from "jose";

// Session tokens and WS tickets (LLD 5.2): HS256 with JWT_SECRET. A session has no `typ`
// claim; a ticket has `typ: "ws"` and a one-time `jti` (enforced by the WS server). Each
// verifier rejects the other kind, so a leaked ticket is never a session. The claim names,
// algorithm and tolerance are shared with the WS server through `common` (jwt-claims.ts).

/**
 * TODO(hardening): no sliding renewal: a session ends 7 days after sign-in even while the
 * user is active (a WS reconnect then gets 401 and goes to sign-in, LLD 5.2).
 */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
export const WS_TICKET_TTL_SECONDS = SHARED_WS_TICKET_TTL_SECONDS;
export const CLOCK_TOLERANCE_SECONDS = JWT_CLOCK_TOLERANCE_SECONDS;
const MIN_SECRET_LENGTH = JWT_MIN_SECRET_LENGTH;
const ALG = JWT_ALGORITHM;

export type SessionClaims = { userId: string };
export type WsTicketClaims = { userId: string; jti: string };
export type Jwt = ReturnType<typeof createJwt>;

/** `now` is injectable for tests. Verifiers return null for any invalid token. */
export function createJwt(secret: string, now: () => Date = () => new Date()) {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`JWT secret must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  const key = new TextEncoder().encode(secret);
  const nowSeconds = () => Math.floor(now().getTime() / 1000);

  function sign(userId: string, claims: JWTPayload, ttlSeconds: number): Promise<string> {
    const iat = nowSeconds();
    return new SignJWT(claims)
      .setProtectedHeader({ alg: ALG })
      .setSubject(userId)
      .setIssuedAt(iat)
      .setExpirationTime(iat + ttlSeconds)
      .sign(key);
  }

  async function verify(token: string): Promise<(JWTPayload & { sub: string }) | null> {
    try {
      const { payload } = await jwtVerify(token, key, {
        algorithms: [ALG],
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
        currentDate: now(),
        requiredClaims: [JWT_CLAIM.subject, JWT_CLAIM.expiresAt],
      });
      if (typeof payload.sub !== "string" || payload.sub === "") return null;
      return { ...payload, sub: payload.sub };
    } catch {
      return null;
    }
  }

  return {
    signSession: (userId: string) => sign(userId, {}, SESSION_TTL_SECONDS),

    async verifySession(token: string): Promise<SessionClaims | null> {
      const payload = await verify(token);
      if (!payload || payload[JWT_CLAIM.type] !== undefined) return null;
      return { userId: payload.sub };
    },

    signWsTicket: (userId: string) =>
      sign(
        userId,
        { [JWT_CLAIM.type]: WS_TICKET_TYPE, [JWT_CLAIM.ticketId]: randomUUID() },
        WS_TICKET_TTL_SECONDS,
      ),

    async verifyWsTicket(token: string): Promise<WsTicketClaims | null> {
      const payload = await verify(token);
      if (!payload || payload[JWT_CLAIM.type] !== WS_TICKET_TYPE) return null;
      if (typeof payload.jti !== "string") return null;
      return { userId: payload.sub, jti: payload.jti };
    },
  };
}
