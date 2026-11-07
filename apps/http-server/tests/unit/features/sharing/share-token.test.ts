import { isShareToken } from "@repo/common";
import { describe, expect, it } from "vitest";
import {
  generateShareToken,
  SHARE_TOKEN_BYTES,
} from "../../../../src/features/sharing/share-token.js";

describe("generateShareToken", () => {
  it("is 32 random bytes as base64url: 43 characters, no padding", () => {
    const token = generateShareToken();
    expect(SHARE_TOKEN_BYTES).toBe(32);
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(isShareToken(token)).toBe(true);
  });

  it("never repeats across many tokens", () => {
    const tokens = new Set(Array.from({ length: 2000 }, generateShareToken));
    expect(tokens.size).toBe(2000);
  });

  it("uses the whole base64url alphabet over many tokens (not a narrowed charset)", () => {
    const seen = new Set(Array.from({ length: 500 }, generateShareToken).join(""));
    expect(seen.size).toBe(64);
  });
});
