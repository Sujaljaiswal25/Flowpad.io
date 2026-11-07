import { describe, expect, it } from "vitest";
import {
  ARGON2_PARAMS,
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "../../../../src/features/auth/password.js";

describe("password", () => {
  it("stores an argon2id hash with the explicit parameters", async () => {
    const hash = await hashPassword("correct horse");
    const { memoryCost, timeCost, parallelism } = ARGON2_PARAMS;
    expect(hash.startsWith(`$argon2id$v=19$m=${memoryCost},t=${timeCost},p=${parallelism}$`)).toBe(
      true,
    );
    expect(hash).not.toContain("correct horse");
  });

  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("correct horse");
    expect(await verifyPassword(hash, "correct horse")).toBe(true);
    expect(await verifyPassword(hash, "correct horsE")).toBe(false);
  });

  it("salts every hash", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });

  it("verifyDummyPassword always fails", async () => {
    expect(await verifyDummyPassword("anything")).toBe(false);
  });
});
