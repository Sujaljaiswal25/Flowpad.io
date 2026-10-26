import { hash, verify, type Algorithm } from "@node-rs/argon2";

// argon2id via @node-rs/argon2: prebuilt binaries per platform, no compiler (LLD 5.2).
// Parameters are explicit (OWASP: 19 MiB, 2 passes, 1 lane) so a library upgrade
// cannot change them silently. Old hashes keep verifying: the PHC string stores its params.
export const ARGON2_PARAMS = {
  // `Algorithm` is a const enum, which isolatedModules cannot read; 2 is Argon2id.
  algorithm: 2 as Algorithm.Argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
};

export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_PARAMS);
}

export function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  return verify(passwordHash, password);
}

let dummyHash: Promise<string> | undefined;

/**
 * For sign-in with an unknown email: does the same work as a real check, so the response
 * time does not reveal whether the email exists. Always false.
 */
export async function verifyDummyPassword(password: string): Promise<false> {
  dummyHash ??= hashPassword("dummy password for timing");
  await verify(await dummyHash, password);
  return false;
}
