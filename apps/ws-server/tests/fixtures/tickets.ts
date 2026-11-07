import { randomUUID } from "node:crypto";
import { JWT_ALGORITHM, WS_TICKET_TTL_SECONDS, WS_TICKET_TYPE } from "@repo/common";
import { SignJWT, type JWTPayload } from "jose";

// Test tickets, signed the way the HTTP server signs them (apps/http-server/src/platform/auth/jwt.ts).

export const TEST_SECRET = "test-secret-test-secret-test-secret";

type TicketOptions = {
  secret?: string;
  claims?: JWTPayload;
  /** Seconds since epoch; defaults to now. */
  iat?: number;
  ttlSeconds?: number;
};

export function signTicket(userId: string, options: TicketOptions = {}): Promise<string> {
  const iat = options.iat ?? Math.floor(Date.now() / 1000);
  return new SignJWT(options.claims ?? { typ: WS_TICKET_TYPE, jti: randomUUID() })
    .setProtectedHeader({ alg: JWT_ALGORITHM })
    .setSubject(userId)
    .setIssuedAt(iat)
    .setExpirationTime(iat + (options.ttlSeconds ?? WS_TICKET_TTL_SECONDS))
    .sign(new TextEncoder().encode(options.secret ?? TEST_SECRET));
}
