import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createElement } from "../elements/element-factory.js";
import {
  AI_MESSAGES,
  AI_PROMPT_MAX,
  aiGenerateBodySchema,
  aiGenerateResponseSchema,
  aiPromptSchema,
  aiUsageResponseSchema,
  apiErrorSchema,
  CANVAS_MESSAGES,
  CANVAS_TITLE_MAX,
  canvasDetailResponseSchema,
  canvasListResponseSchema,
  canvasResponseSchema,
  createCanvasBodySchema,
  createShareLinkBodySchema,
  hasRole,
  isCanvasId,
  isShareToken,
  joinShareResponseSchema,
  SHARE_LINK_ROLES,
  shareLinkListResponseSchema,
  shareLinkResponseSchema,
  renameCanvasBodySchema,
  ROLES,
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

describe("share link schemas", () => {
  const token = "A".repeat(42) + "_";

  it("accepts EDITOR and VIEWER links only, with optional expiry and reset", () => {
    expect(createShareLinkBodySchema.safeParse({ role: "VIEWER" }).success).toBe(true);
    expect(
      createShareLinkBodySchema.safeParse({
        role: "EDITOR",
        expiresAt: "2026-10-21T00:00:00.000Z",
        reset: true,
      }).success,
    ).toBe(true);
    expect(createShareLinkBodySchema.safeParse({ role: "VIEWER", expiresAt: null }).success).toBe(
      true,
    );
    for (const body of [{ role: "OWNER" }, {}, { role: "VIEWER", expiresAt: "tomorrow" }]) {
      expect(createShareLinkBodySchema.safeParse(body).success).toBe(false);
    }
  });

  it("isShareToken accepts exactly 43 base64url characters", () => {
    expect(isShareToken(token)).toBe(true);
    expect(isShareToken("-".repeat(43))).toBe(true);
    for (const bad of [token.slice(1), `${token}A`, `${token.slice(1)}=`, `${token.slice(1)}+`]) {
      expect(isShareToken(bad)).toBe(false);
    }
    expect(isShareToken(undefined)).toBe(false);
  });

  it("parses link, list and join responses", () => {
    const link = {
      id: "l1",
      token,
      url: `http://localhost:3000/join/${token}`,
      role: "EDITOR",
      expiresAt: null,
    };
    expect(shareLinkResponseSchema.safeParse(link).success).toBe(true);
    expect(shareLinkListResponseSchema.safeParse({ links: [link] }).success).toBe(true);
    expect(joinShareResponseSchema.safeParse({ canvasId: "c1", role: "OWNER" }).success).toBe(true);
    expect(SHARE_LINK_ROLES).toEqual(["EDITOR", "VIEWER"]);
  });
});

describe("ERROR_CODES", () => {
  it("has a status for every code (LLD 5.4)", () => {
    expect(Object.keys(ERROR_STATUS).sort()).toEqual([...ERROR_CODES].sort());
    expect(ERROR_STATUS.VALIDATION_ERROR).toBe(400);
    expect(ERROR_STATUS.PAYLOAD_TOO_LARGE).toBe(413);
    expect(ERROR_STATUS.RATE_LIMITED).toBe(429);
    expect(ERROR_STATUS.INTERNAL).toBe(500);
    expect(ERROR_STATUS.AI_FAILED).toBe(502);
    expect(ERROR_STATUS.AI_BUSY).toBe(503);
    expect(ERROR_STATUS.AI_UNAVAILABLE).toBe(503);
  });
});

describe("aiPromptSchema", () => {
  it("trims the prompt", () => {
    expect(aiPromptSchema.parse("  login flow \n")).toBe("login flow");
  });

  it("accepts 1 and 500 characters and rejects 501", () => {
    expect(aiPromptSchema.safeParse("x").success).toBe(true);
    expect(aiPromptSchema.safeParse("x".repeat(AI_PROMPT_MAX)).success).toBe(true);
    expect(aiPromptSchema.safeParse("x".repeat(AI_PROMPT_MAX + 1)).success).toBe(false);
    expect(AI_PROMPT_MAX).toBe(500);
  });

  it("rejects an empty or blank prompt and a non-string", () => {
    for (const value of ["", "   \n\t", undefined, 42]) {
      expect(aiPromptSchema.safeParse(value).success).toBe(false);
    }
  });

  it("counts the length after trimming", () => {
    expect(aiPromptSchema.safeParse(` ${"x".repeat(AI_PROMPT_MAX)} `).success).toBe(true);
  });

  it("never quotes the prompt in its messages", () => {
    const prompt = "secret plan ".repeat(50);
    const result = aiPromptSchema.safeParse(prompt);
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).not.toContain("secret plan");
    expect(result.error?.issues[0]?.message).toBe(AI_MESSAGES.promptTooLong);
    expect(aiPromptSchema.safeParse(" ").error?.issues[0]?.message).toBe(
      AI_MESSAGES.promptRequired,
    );
  });
});

describe("aiUsageResponseSchema", () => {
  const usage = { used: 3, limit: 15, resetsAt: "2026-10-25T00:00:00.000Z" };

  it("accepts used, limit and an ISO resetsAt", () => {
    expect(aiUsageResponseSchema.parse(usage)).toEqual(usage);
    expect(aiUsageResponseSchema.safeParse({ ...usage, used: 0 }).success).toBe(true);
  });

  it("rejects negative or fractional counts, a zero limit and a non-ISO resetsAt", () => {
    for (const bad of [
      { ...usage, used: -1 },
      { ...usage, used: 1.5 },
      { ...usage, limit: 0 },
      { ...usage, resetsAt: "tomorrow" },
      { used: 3, limit: 15 },
    ]) {
      expect(aiUsageResponseSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("has the exact daily limit message (LLD 5.4)", () => {
    expect(AI_MESSAGES.dailyLimit).toBe("You have reached your daily limit.");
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

describe("hasRole", () => {
  it("orders OWNER > EDITOR > VIEWER", () => {
    const expected: Record<string, boolean> = {
      "OWNER>=OWNER": true,
      "OWNER>=EDITOR": true,
      "OWNER>=VIEWER": true,
      "EDITOR>=OWNER": false,
      "EDITOR>=EDITOR": true,
      "EDITOR>=VIEWER": true,
      "VIEWER>=OWNER": false,
      "VIEWER>=EDITOR": false,
      "VIEWER>=VIEWER": true,
    };
    for (const role of ROLES) {
      for (const min of ROLES) {
        expect(hasRole(role, min), `${role}>=${min}`).toBe(expected[`${role}>=${min}`]);
      }
    }
  });
});

describe("canvas title schemas", () => {
  it("trims the title and makes it optional on create", () => {
    expect(createCanvasBodySchema.parse({})).toEqual({});
    expect(createCanvasBodySchema.parse({ title: "  Plan  " })).toEqual({ title: "Plan" });
    expect(
      renameCanvasBodySchema.parse({ title: "x".repeat(CANVAS_TITLE_MAX) }).title,
    ).toHaveLength(CANVAS_TITLE_MAX);
  });

  it("rejects empty, whitespace-only, too long and missing titles without quoting them", () => {
    const cases: unknown[] = [{ title: "" }, { title: "   " }, { title: "y".repeat(101) }, {}];
    for (const body of cases) {
      const result = renameCanvasBodySchema.safeParse(body);
      expect(result.success).toBe(false);
      if (result.success) continue;
      const message = result.error.issues[0]?.message ?? "";
      expect(Object.values(CANVAS_MESSAGES)).toContain(message);
      expect(message).not.toContain("yyy");
    }
    expect(createCanvasBodySchema.safeParse({ title: "   " }).success).toBe(false);
  });
});

describe("isCanvasId", () => {
  it("accepts a cuid and rejects anything else", () => {
    expect(isCanvasId("cmb1x2y3z0000abcd1234efgh")).toBe(true);
    for (const bad of ["", "x", "not-a-cuid", "CMB1X2Y3Z0000ABCD1234EFGH", "c".repeat(26), 42]) {
      expect(isCanvasId(bad), String(bad)).toBe(false);
    }
  });
});

describe("canvas response schemas", () => {
  const meta = {
    id: "cmb1x2y3z0000abcd1234efgh",
    title: "Plan",
    thumbnail: null,
    createdAt: "2026-10-18T10:00:00.000Z",
    updatedAt: "2026-10-18T11:00:00.000Z",
  };

  it("parses the list without elements", () => {
    const summary = {
      id: meta.id,
      title: "Plan",
      thumbnail: null,
      role: "VIEWER",
      updatedAt: meta.updatedAt,
    };
    const parsed = canvasListResponseSchema.parse({ canvases: [{ ...summary, elements: [1] }] });
    expect(parsed.canvases[0]).toEqual(summary);
  });

  it("parses a canvas with elements and role", () => {
    const parsed = canvasDetailResponseSchema.parse({
      canvas: { ...meta, elements: [{ a: 1 }] },
      role: "OWNER",
    });
    expect(parsed.canvas.elements).toEqual([{ a: 1 }]);
    expect(canvasResponseSchema.parse({ canvas: meta })).toEqual({ canvas: meta });
    expect(
      canvasDetailResponseSchema.safeParse({ canvas: { ...meta, elements: [] }, role: "ADMIN" })
        .success,
    ).toBe(false);
  });
});

describe("aiGenerateBodySchema", () => {
  it("takes a trimmed prompt and drops other fields", () => {
    expect(aiGenerateBodySchema.parse({ prompt: " flow ", extra: 1 })).toEqual({ prompt: "flow" });
  });

  it("rejects a missing, blank or too long prompt without quoting it", () => {
    for (const body of [{}, { prompt: "  " }, { prompt: "secret ".repeat(80) }, null]) {
      const result = aiGenerateBodySchema.safeParse(body);
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error?.issues)).not.toContain("secret");
    }
  });
});

describe("aiGenerateResponseSchema", () => {
  const element = createElement({ type: "rectangle", x: 0, y: 0, width: 120, height: 60 });

  it("accepts valid elements and usage with used and limit", () => {
    const body = { elements: [element], usage: { used: 1, limit: 15 } };
    expect(aiGenerateResponseSchema.parse(body)).toEqual(body);
  });

  it("rejects an invalid element or a missing usage", () => {
    expect(
      aiGenerateResponseSchema.safeParse({
        elements: [{ ...element, width: Number.NaN }],
        usage: { used: 1, limit: 15 },
      }).success,
    ).toBe(false);
    expect(aiGenerateResponseSchema.safeParse({ elements: [element] }).success).toBe(false);
  });
});
