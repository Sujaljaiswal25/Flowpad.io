import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import {
  CLOCK_TOLERANCE_SECONDS,
  createJwt,
  SESSION_TTL_SECONDS,
  WS_TICKET_TTL_SECONDS,
} from "../../../../src/platform/auth/jwt.js";

const SECRET = "s".repeat(32);
const key = new TextEncoder().encode(SECRET);
const T0 = new Date("2026-01-01T00:00:00Z");
const at = (seconds: number) => () => new Date(T0.getTime() + seconds * 1000);

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

describe("session tokens", () => {
  it("round-trips sub with iat and a 7 day exp", async () => {
    const jwt = createJwt(SECRET, at(0));
    const token = await jwt.signSession("user-1");
    const payload = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString());
    expect(payload).toEqual({
      sub: "user-1",
      iat: T0.getTime() / 1000,
      exp: T0.getTime() / 1000 + SESSION_TTL_SECONDS,
    });
    expect(await jwt.verifySession(token)).toEqual({ userId: "user-1" });
  });

  it("expires after 7 days, with a small clock tolerance", async () => {
    const token = await createJwt(SECRET, at(0)).signSession("user-1");
    const almost = SESSION_TTL_SECONDS + CLOCK_TOLERANCE_SECONDS - 1;
    expect(await createJwt(SECRET, at(almost)).verifySession(token)).not.toBeNull();
    const past = SESSION_TTL_SECONDS + CLOCK_TOLERANCE_SECONDS + 1;
    expect(await createJwt(SECRET, at(past)).verifySession(token)).toBeNull();
  });

  it("rejects a wrong secret", async () => {
    const token = await createJwt("x".repeat(32), at(0)).signSession("user-1");
    expect(await createJwt(SECRET, at(0)).verifySession(token)).toBeNull();
  });

  it("rejects alg none", async () => {
    const now = T0.getTime() / 1000;
    const token = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: "user-1", iat: now, exp: now + 60 })}.`;
    expect(await createJwt(SECRET, at(0)).verifySession(token)).toBeNull();
  });

  it("rejects a different algorithm with the same secret", async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS512" })
      .setSubject("user-1")
      .setIssuedAt(T0.getTime() / 1000)
      .setExpirationTime(T0.getTime() / 1000 + 60)
      .sign(key);
    expect(await createJwt(SECRET, at(0)).verifySession(token)).toBeNull();
  });

  it("rejects a token without sub", async () => {
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt(T0.getTime() / 1000)
      .setExpirationTime(T0.getTime() / 1000 + 60)
      .sign(key);
    expect(await createJwt(SECRET, at(0)).verifySession(token)).toBeNull();
  });

  it("rejects garbage", async () => {
    expect(await createJwt(SECRET, at(0)).verifySession("not.a.jwt")).toBeNull();
    expect(await createJwt(SECRET, at(0)).verifySession("")).toBeNull();
  });

  it("rejects a ws ticket as a session", async () => {
    const jwt = createJwt(SECRET, at(0));
    expect(await jwt.verifySession(await jwt.signWsTicket("user-1"))).toBeNull();
  });
});

describe("ws tickets", () => {
  it("round-trips sub and a random UUID jti, valid for 60 seconds", async () => {
    const jwt = createJwt(SECRET, at(0));
    const ticket = await jwt.signWsTicket("user-1");
    const result = await jwt.verifyWsTicket(ticket);
    expect(result?.userId).toBe("user-1");
    expect(result?.jti).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    const other = await jwt.verifyWsTicket(await jwt.signWsTicket("user-1"));
    expect(other?.jti).not.toBe(result?.jti);

    const late = WS_TICKET_TTL_SECONDS + CLOCK_TOLERANCE_SECONDS + 1;
    expect(await createJwt(SECRET, at(late)).verifyWsTicket(ticket)).toBeNull();
  });

  it("rejects a session token as a ticket", async () => {
    const jwt = createJwt(SECRET, at(0));
    expect(await jwt.verifyWsTicket(await jwt.signSession("user-1"))).toBeNull();
  });

  it("rejects a ticket without jti or with the wrong typ", async () => {
    const sign = (claims: Record<string, unknown>) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "HS256" })
        .setSubject("user-1")
        .setExpirationTime(T0.getTime() / 1000 + 60)
        .sign(key);
    const jwt = createJwt(SECRET, at(0));
    expect(await jwt.verifyWsTicket(await sign({ typ: "ws" }))).toBeNull();
    expect(
      await jwt.verifyWsTicket(await sign({ typ: "other", jti: crypto.randomUUID() })),
    ).toBeNull();
  });
});

describe("createJwt", () => {
  it("refuses a secret shorter than 32 characters", () => {
    expect(() => createJwt("short")).toThrow();
  });
});
