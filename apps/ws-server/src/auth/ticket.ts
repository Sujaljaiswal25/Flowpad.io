import {
  JWT_ALGORITHM,
  JWT_CLAIM,
  JWT_CLOCK_TOLERANCE_SECONDS,
  JWT_MIN_SECRET_LENGTH,
  WS_TICKET_TYPE,
} from "@repo/common";
import { jwtVerify } from "jose";
import type { Clock, TimerHandle } from "../clock.js";

// WS ticket verification (LLD 5.2, 6.1). The HTTP server signs tickets (its lib/jwt.ts);
// both apps share only the claim names, algorithm and tolerance from `common`.

const CLEANUP_INTERVAL_MS = 60_000;

export type TicketClaims = { userId: string };

export type TicketVerifier = {
  /** The user id for a valid, unused ticket; null otherwise. Marks the jti as used. */
  verify(ticket: string): Promise<TicketClaims | null>;
  /** Used jtis still remembered (tests). */
  usedCount(): number;
  dispose(): void;
};

export function createTicketVerifier({
  secret,
  clock,
}: {
  secret: string;
  clock: Clock;
}): TicketVerifier {
  if (secret.length < JWT_MIN_SECRET_LENGTH) {
    throw new Error(`JWT secret must be at least ${JWT_MIN_SECRET_LENGTH} characters`);
  }
  const key = new TextEncoder().encode(secret);
  /** jti -> when it can be forgotten (its expiry plus the tolerance), in ms. */
  const used = new Map<string, number>();

  const cleanup = () => {
    const now = clock.now();
    for (const [jti, forgetAt] of used) if (forgetAt <= now) used.delete(jti);
  };
  const timer: TimerHandle = clock.setInterval(cleanup, CLEANUP_INTERVAL_MS);
  timer.unref?.();

  return {
    async verify(ticket) {
      let payload;
      try {
        ({ payload } = await jwtVerify(ticket, key, {
          algorithms: [JWT_ALGORITHM],
          clockTolerance: JWT_CLOCK_TOLERANCE_SECONDS,
          currentDate: new Date(clock.now()),
          requiredClaims: [JWT_CLAIM.subject, JWT_CLAIM.expiresAt, JWT_CLAIM.ticketId],
        }));
      } catch {
        return null;
      }
      const { sub, jti, exp } = payload;
      if (payload[JWT_CLAIM.type] !== WS_TICKET_TYPE) return null;
      if (typeof sub !== "string" || sub === "" || typeof jti !== "string" || jti === "") {
        return null;
      }
      // Checked and set with no await in between, so concurrent uses cannot both pass.
      if (used.has(jti)) return null;
      used.set(jti, ((exp ?? 0) + JWT_CLOCK_TOLERANCE_SECONDS) * 1000);
      return { userId: sub };
    },
    usedCount: () => {
      cleanup();
      return used.size;
    },
    dispose: () => clock.clearInterval(timer),
  };
}
