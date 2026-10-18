import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  apiErrorSchema,
  AUTH_MESSAGES,
  ERROR_CODES,
  ERROR_STATUS,
  healthResponseSchema,
  publicUserSchema,
  signinBodySchema,
  signupBodySchema,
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

describe("signupBodySchema", () => {
  const valid = { name: "Ada", email: "ada@example.com", password: "12345678" };

  it("trims the name and trims and lowercases the email", () => {
    expect(
      signupBodySchema.parse({ ...valid, name: "  Ada  ", email: "  Ada@Example.COM " }),
    ).toEqual({ name: "Ada", email: "ada@example.com", password: "12345678" });
  });

  it("enforces name 1..60 after trimming", () => {
    expect(signupBodySchema.safeParse({ ...valid, name: "   " }).success).toBe(false);
    expect(signupBodySchema.safeParse({ ...valid, name: "x".repeat(60) }).success).toBe(true);
    expect(signupBodySchema.safeParse({ ...valid, name: "x".repeat(61) }).success).toBe(false);
  });

  it("enforces password 8..128 and does not trim it", () => {
    expect(signupBodySchema.safeParse({ ...valid, password: "1234567" }).success).toBe(false);
    expect(signupBodySchema.safeParse({ ...valid, password: "x".repeat(128) }).success).toBe(true);
    expect(signupBodySchema.safeParse({ ...valid, password: "x".repeat(129) }).success).toBe(false);
    expect(signupBodySchema.parse({ ...valid, password: " 1234567 " }).password).toBe(" 1234567 ");
  });

  it("rejects a bad email", () => {
    expect(signupBodySchema.safeParse({ ...valid, email: "nope" }).success).toBe(false);
  });
});

describe("signinBodySchema", () => {
  it("normalizes the email like signup", () => {
    expect(signinBodySchema.parse({ email: " A@B.com ", password: "x" })).toEqual({
      email: "a@b.com",
      password: "x",
    });
  });

  it("requires a password of at most 128 characters", () => {
    expect(signinBodySchema.safeParse({ email: "a@b.com", password: "" }).success).toBe(false);
    expect(
      signinBodySchema.safeParse({ email: "a@b.com", password: "x".repeat(129) }).success,
    ).toBe(false);
  });
});

describe("publicUserSchema", () => {
  it("strips passwordHash and other private fields", () => {
    const user = publicUserSchema.parse({
      id: "u1",
      name: "Ada",
      email: "ada@example.com",
      avatar: null,
      passwordHash: "$argon2id$...",
    });
    expect(user).toEqual({ id: "u1", name: "Ada", email: "ada@example.com", avatar: null });
  });
});

describe("auth messages", () => {
  const messages = Object.values(AUTH_MESSAGES);
  const issuesOf = (schema: z.ZodType, input: unknown) => {
    const result = schema.safeParse(input);
    if (result.success) throw new Error("expected failure");
    return result.error.issues.map((issue) => issue.message);
  };

  it("uses only the friendly messages, never the submitted values", () => {
    const badSignups = [
      { name: "", email: "evil<script>@", password: "abc1234" },
      { name: "N".repeat(61), email: "x".repeat(250) + "@b.co", password: "P".repeat(129) },
      {},
      { name: 42, email: null, password: ["secret-array"] },
    ];
    for (const input of badSignups) {
      for (const message of issuesOf(signupBodySchema, input)) {
        expect(messages).toContain(message);
        expect(message).not.toMatch(/evil|abc1234|NNN|PPP|secret-array/);
      }
    }
    for (const message of issuesOf(signinBodySchema, { email: "nope", password: "" })) {
      expect(messages).toContain(message);
    }
  });

  it("maps each field to its message", () => {
    expect(
      issuesOf(signupBodySchema, { name: " ", email: "a@b.co", password: "12345678" }),
    ).toEqual([AUTH_MESSAGES.nameRequired]);
    expect(issuesOf(signupBodySchema, { name: "A", email: "nope", password: "12345678" })).toEqual([
      AUTH_MESSAGES.emailInvalid,
    ]);
    expect(issuesOf(signupBodySchema, { name: "A", email: "a@b.co", password: "1234567" })).toEqual(
      [AUTH_MESSAGES.passwordTooShort],
    );
    expect(issuesOf(signinBodySchema, { email: "a@b.co", password: "" })).toEqual([
      AUTH_MESSAGES.passwordRequired,
    ]);
  });
});
