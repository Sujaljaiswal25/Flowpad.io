import { randomBytes } from "node:crypto";

export const SHARE_TOKEN_BYTES = 32;

/** A share link token (LLD 4): 32 bytes from the CSPRNG, base64url (43 characters). */
export function generateShareToken(): string {
  return randomBytes(SHARE_TOKEN_BYTES).toString("base64url");
}
