import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { systemClock } from "../../../src/clock.js";
import { signTicket, TEST_SECRET } from "../../fixtures/tickets.js";
import { createTicketVerifier } from "../../../src/auth/ticket.js";

let verifier: ReturnType<typeof createTicketVerifier>;

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-10-18T12:00:00Z") });
  verifier = createTicketVerifier({ secret: TEST_SECRET, clock: systemClock });
});
afterEach(() => {
  verifier.dispose();
  vi.useRealTimers();
});

describe("createTicketVerifier", () => {
  it("accepts a valid ticket once and returns the user id", async () => {
    const ticket = await signTicket("user-1");
    expect(await verifier.verify(ticket)).toEqual({ userId: "user-1" });
  });

  it("rejects a reused jti", async () => {
    const ticket = await signTicket("user-1");
    expect(await verifier.verify(ticket)).not.toBeNull();
    expect(await verifier.verify(ticket)).toBeNull();
    const sameJti = await signTicket("user-1", { claims: { typ: "ws", jti: "fixed" } });
    const again = await signTicket("user-1", {
      claims: { typ: "ws", jti: "fixed" },
      iat: 1 + Date.now() / 1000,
    });
    expect(await verifier.verify(sameJti)).not.toBeNull();
    expect(await verifier.verify(again)).toBeNull();
  });

  it("lets only one of two concurrent uses of a ticket through", async () => {
    const ticket = await signTicket("user-1");
    const results = await Promise.all([verifier.verify(ticket), verifier.verify(ticket)]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("rejects an expired ticket (after the 5 second tolerance)", async () => {
    const ticket = await signTicket("user-1");
    vi.advanceTimersByTime(64_000);
    const stillOk = await signTicket("user-2", { iat: Date.now() / 1000 - 64 });
    expect(await verifier.verify(stillOk)).not.toBeNull();
    vi.advanceTimersByTime(2_000);
    expect(await verifier.verify(ticket)).toBeNull();
  });

  it("rejects a wrong or missing typ (a session token is not a ticket)", async () => {
    for (const claims of [{ jti: "a" }, { typ: "session", jti: "b" }]) {
      expect(await verifier.verify(await signTicket("user-1", { claims }))).toBeNull();
    }
  });

  it("rejects a ticket without a jti", async () => {
    expect(await verifier.verify(await signTicket("user-1", { claims: { typ: "ws" } }))).toBeNull();
  });

  it("rejects a wrong secret, alg none and garbage", async () => {
    const wrong = await signTicket("user-1", { secret: "another-secret-another-secret-12345" });
    expect(await verifier.verify(wrong)).toBeNull();
    const [, payload] = (await signTicket("user-1")).split(".");
    const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${payload}.`;
    expect(await verifier.verify(none)).toBeNull();
    expect(await verifier.verify("not-a-jwt")).toBeNull();
    expect(await verifier.verify("")).toBeNull();
  });

  it("forgets used jtis once their ticket has expired", async () => {
    await verifier.verify(await signTicket("user-1"));
    await verifier.verify(await signTicket("user-2"));
    expect(verifier.usedCount()).toBe(2);
    vi.advanceTimersByTime(5 * 60_000);
    expect(verifier.usedCount()).toBe(0);
  });
});
