// JWT rules shared by the HTTP server (signs) and the WS server (verifies tickets), LLD 5.2.
// Each app keeps its own sign/verify code; only these names and numbers are shared.

export const JWT_ALGORITHM = "HS256";
export const JWT_CLOCK_TOLERANCE_SECONDS = 5;
export const JWT_MIN_SECRET_LENGTH = 32;

export const WS_TICKET_TTL_SECONDS = 60;
/** The `typ` claim value of a WS ticket. A session has no `typ`. */
export const WS_TICKET_TYPE = "ws";

/** Claim names: `sub` user id, `typ` token kind, `jti` one-time ticket id. */
export const JWT_CLAIM = {
  subject: "sub",
  expiresAt: "exp",
  issuedAt: "iat",
  type: "typ",
  ticketId: "jti",
} as const;
