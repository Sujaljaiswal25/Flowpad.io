import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  apiErrorSchema,
  ERROR_CODES,
  ERROR_STATUS,
  healthResponseSchema,
  toValidationDetails,
  validationDetailsSchema,
} from "./api-schemas.js";

describe("ERROR_CODES", () => {
  it("has a status for every code (LLD 5.4)", () => {
    expect(Object.keys(ERROR_STATUS).sort()).toEqual([...ERROR_CODES].sort());
    expect(ERROR_STATUS.VALIDATION_ERROR).toBe(400);
    expect(ERROR_STATUS.PAYLOAD_TOO_LARGE).toBe(413);
    expect(ERROR_STATUS.RATE_LIMITED).toBe(429);
    expect(ERROR_STATUS.INTERNAL).toBe(500);
  });
});

describe("apiErrorSchema", () => {
  it("accepts the error shape with and without details", () => {
    expect(apiErrorSchema.safeParse({ error: { code: "NOT_FOUND", message: "x" } }).success).toBe(
      true,
    );
    expect(
      apiErrorSchema.safeParse({
        error: { code: "VALIDATION_ERROR", message: "x", details: { issues: [] } },
      }).success,
    ).toBe(true);
  });

  it("rejects unknown codes", () => {
    expect(apiErrorSchema.safeParse({ error: { code: "TEAPOT", message: "x" } }).success).toBe(
      false,
    );
  });
});

describe("toValidationDetails", () => {
  const schema = z.object({ email: z.email(), password: z.string().min(8) });

  it("keeps only path and message, never the submitted values", () => {
    const result = schema.safeParse({ email: "secret-not-an-email", password: "short7!" });
    expect(result.success).toBe(false);
    if (result.success) return;

    const details = toValidationDetails(result.error);
    expect(validationDetailsSchema.parse(details)).toEqual(details);
    expect(details.issues.map((issue) => issue.path)).toEqual(["email", "password"]);
    for (const issue of details.issues)
      expect(Object.keys(issue).sort()).toEqual(["message", "path"]);
    const json = JSON.stringify(details);
    expect(json).not.toContain("short7!");
    expect(json).not.toContain("secret-not-an-email");
  });

  it("joins nested paths with dots and uses an empty path for the root", () => {
    const nested = z.object({ a: z.array(z.object({ b: z.number() })) });
    const result = nested.safeParse({ a: [{ b: "x" }] });
    if (result.success) throw new Error("expected failure");
    expect(toValidationDetails(result.error).issues[0]?.path).toBe("a.0.b");

    const root = z.object({}).safeParse(undefined);
    if (root.success) throw new Error("expected failure");
    expect(toValidationDetails(root.error).issues[0]?.path).toBe("");
  });
});

describe("healthResponseSchema", () => {
  it("accepts { ok: true }", () => {
    expect(healthResponseSchema.parse({ ok: true })).toEqual({ ok: true });
  });
});
