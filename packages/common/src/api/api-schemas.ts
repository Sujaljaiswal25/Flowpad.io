import { z } from "zod";
import { canvasElementSchema } from "../elements/element.js";

// HTTP request and response contracts shared by the server and the web app (LLD 5.3, 5.4).

/** Error codes and their HTTP status (LLD 5.4). */
export const ERROR_STATUS = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  INVALID_LINK: 410,
  PAYLOAD_TOO_LARGE: 413,
  DAILY_LIMIT_REACHED: 429,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  AI_FAILED: 502,
  AI_BUSY: 503,
  AI_UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export const ERROR_CODES = Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]];

export const errorCodeSchema = z.enum(ERROR_CODES);

/** One failed field. Only the path and message, never the submitted value. */
export const validationIssueSchema = z.object({ path: z.string(), message: z.string() });

export const validationDetailsSchema = z.object({ issues: z.array(validationIssueSchema) });

export type ValidationDetails = z.infer<typeof validationDetailsSchema>;

/** Every error response: `{ error: { code, message, details? } }`. */
export const apiErrorSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;

/** Turns zod issues into `VALIDATION_ERROR` details (dotted paths, "" for the root). */
export function toValidationDetails(error: z.ZodError): ValidationDetails {
  return {
    issues: error.issues.map((issue) => ({
      path: issue.path.map(String).join("."),
      message: issue.message,
    })),
  };
}

export const healthResponseSchema = z.object({ ok: z.literal(true) });

export type HealthResponse = z.infer<typeof healthResponseSchema>;

// ---- Auth (LLD 5.2, 5.3) ----

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const NAME_MAX = 60;

/**
 * Every auth validation message, in one place. Shown in the forms and returned by the
 * server. They never quote the submitted value.
 */
export const AUTH_MESSAGES = {
  nameRequired: "Enter your name.",
  nameTooLong: `Use at most ${NAME_MAX} characters.`,
  emailInvalid: "Enter a valid email address.",
  passwordRequired: "Enter your password.",
  passwordTooShort: `Use at least ${PASSWORD_MIN} characters.`,
  passwordTooLong: `Use at most ${PASSWORD_MAX} characters.`,
} as const;

/** Emails are compared trimmed and lowercased everywhere (unique in the database). */
const emailSchema = z
  .string({ error: AUTH_MESSAGES.emailInvalid })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: AUTH_MESSAGES.emailInvalid }).max(254, AUTH_MESSAGES.emailInvalid));

export const signupBodySchema = z.object({
  name: z
    .string({ error: AUTH_MESSAGES.nameRequired })
    .trim()
    .min(1, AUTH_MESSAGES.nameRequired)
    .max(NAME_MAX, AUTH_MESSAGES.nameTooLong),
  email: emailSchema,
  password: z
    .string({ error: AUTH_MESSAGES.passwordTooShort })
    .min(PASSWORD_MIN, AUTH_MESSAGES.passwordTooShort)
    .max(PASSWORD_MAX, AUTH_MESSAGES.passwordTooLong),
});

export type SignupBody = z.infer<typeof signupBodySchema>;

/** No minimum beyond 1: old rules must not lock anyone out; the hash check decides. */
export const signinBodySchema = z.object({
  email: emailSchema,
  password: z
    .string({ error: AUTH_MESSAGES.passwordRequired })
    .min(1, AUTH_MESSAGES.passwordRequired)
    .max(PASSWORD_MAX, AUTH_MESSAGES.passwordTooLong),
});

export type SigninBody = z.infer<typeof signinBodySchema>;

/** The only user shape the API returns. Never includes passwordHash. */
export const publicUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  avatar: z.string().nullable(),
});

export type PublicUser = z.infer<typeof publicUserSchema>;

export const userResponseSchema = z.object({ user: publicUserSchema });

export type UserResponse = z.infer<typeof userResponseSchema>;

export const wsTicketResponseSchema = z.object({ ticket: z.string() });

export type WsTicketResponse = z.infer<typeof wsTicketResponseSchema>;

// ---- Canvases (LLD 5.3) ----

export const ROLES = ["OWNER", "EDITOR", "VIEWER"] as const;

export const roleSchema = z.enum(ROLES);

export type Role = z.infer<typeof roleSchema>;

const ROLE_RANK: Record<Role, number> = { VIEWER: 1, EDITOR: 2, OWNER: 3 };

/** True if `role` is at least `minRole` (OWNER > EDITOR > VIEWER). */
export function hasRole(role: Role, minRole: Role): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minRole];
}

export const CANVAS_TITLE_MAX = 100;

/** At most this many canvases in GET /canvases (newest first). */
export const CANVAS_LIST_LIMIT = 200;

/** Canvas validation messages. They never quote the submitted value. */
export const CANVAS_MESSAGES = {
  titleRequired: "Enter a title.",
  titleTooLong: `Use at most ${CANVAS_TITLE_MAX} characters.`,
} as const;

export const canvasTitleSchema = z
  .string({ error: CANVAS_MESSAGES.titleRequired })
  .trim()
  .min(1, CANVAS_MESSAGES.titleRequired)
  .max(CANVAS_TITLE_MAX, CANVAS_MESSAGES.titleTooLong);

/** No title: the database default ("Untitled"). */
export const createCanvasBodySchema = z.object({ title: canvasTitleSchema.optional() });

export type CreateCanvasBody = z.infer<typeof createCanvasBodySchema>;

export const renameCanvasBodySchema = z.object({ title: canvasTitleSchema });

export type RenameCanvasBody = z.infer<typeof renameCanvasBodySchema>;

/** Canvas ids are Prisma `cuid()` values (cuid v1: "c" and 24 lowercase letters or digits). */
const CANVAS_ID_PATTERN = /^c[a-z0-9]{24}$/;

/** A malformed id is answered like a missing canvas (404), so it is a check, not a schema. */
export function isCanvasId(value: unknown): value is string {
  return typeof value === "string" && CANVAS_ID_PATTERN.test(value);
}

const isoDateSchema = z.iso.datetime();

/** A canvas without its elements (POST and PATCH responses). */
export const canvasMetaSchema = z.object({
  id: z.string(),
  title: z.string(),
  thumbnail: z.string().nullable(),
  createdAt: isoDateSchema,
  updatedAt: isoDateSchema,
});

export type CanvasMeta = z.infer<typeof canvasMetaSchema>;

/** One dashboard card. Never includes elements. */
export const canvasSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  thumbnail: z.string().nullable(),
  role: roleSchema,
  updatedAt: isoDateSchema,
});

export type CanvasSummary = z.infer<typeof canvasSummarySchema>;

export const canvasListResponseSchema = z.object({ canvases: z.array(canvasSummarySchema) });

export type CanvasListResponse = z.infer<typeof canvasListResponseSchema>;

export const canvasResponseSchema = z.object({ canvas: canvasMetaSchema });

export type CanvasResponse = z.infer<typeof canvasResponseSchema>;

/**
 * GET /canvases/:id. Elements are `unknown[]` here: the client validates each one with
 * `canvasElementSchema` when it loads the scene, so one bad stored element cannot break the
 * whole response.
 */
export const canvasDetailResponseSchema = z.object({
  canvas: canvasMetaSchema.extend({ elements: z.array(z.unknown()) }),
  role: roleSchema,
});

export type CanvasDetailResponse = z.infer<typeof canvasDetailResponseSchema>;

// ---- Thumbnails (LLD 5.3, task 3.7) ----

/** Longest thumbnail data URL, whole string (prefix included). */
export const THUMBNAIL_MAX_LENGTH = 100 * 1024;

/**
 * PUT /canvases/:id/thumbnail. `null` clears it (an empty scene). The server also checks
 * the prefix (PNG or JPEG base64 only) and the image signature of the decoded bytes.
 */
export const thumbnailBodySchema = z.object({
  dataUrl: z
    .string({ error: "Send a data URL or null." })
    .max(THUMBNAIL_MAX_LENGTH, "The thumbnail is too large (100 KB max).")
    .nullable(),
});

export type ThumbnailBody = z.infer<typeof thumbnailBodySchema>;

// ---- Share links (LLD 4, 5.3, task 4.3) ----

/** A link grants one of these; never OWNER. At most one link per role per canvas. */
export const SHARE_LINK_ROLES = ["EDITOR", "VIEWER"] as const;

export const shareLinkRoleSchema = z.enum(SHARE_LINK_ROLES);

export type ShareLinkRole = z.infer<typeof shareLinkRoleSchema>;

/** Tokens are 32 random bytes, base64url without padding: 43 characters. */
const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** A malformed token is answered like an unknown one (410), so it is a check, not a schema. */
export function isShareToken(value: unknown): value is string {
  return typeof value === "string" && SHARE_TOKEN_PATTERN.test(value);
}

/**
 * POST /canvases/:id/share-links. Without `reset` an existing link for the role is returned
 * unchanged (idempotent). `reset: true` replaces its token (and expiry) in one transaction.
 * `expiresAt` null or missing means never; the server checks it is in the future.
 */
export const createShareLinkBodySchema = z.object({
  role: shareLinkRoleSchema,
  expiresAt: isoDateSchema.nullable().optional(),
  reset: z.boolean().optional(),
});

export type CreateShareLinkBody = z.infer<typeof createShareLinkBodySchema>;

/** One link, as the OWNER sees it (the token is a secret: owner-only routes). */
export const shareLinkResponseSchema = z.object({
  id: z.string(),
  token: z.string(),
  url: z.string(),
  role: shareLinkRoleSchema,
  expiresAt: isoDateSchema.nullable(),
});

export type ShareLinkResponse = z.infer<typeof shareLinkResponseSchema>;

export const shareLinkListResponseSchema = z.object({ links: z.array(shareLinkResponseSchema) });

export type ShareLinkListResponse = z.infer<typeof shareLinkListResponseSchema>;

/** POST /share/:token/join: the caller's role after joining (never lower than before). */
export const joinShareResponseSchema = z.object({ canvasId: z.string(), role: roleSchema });

export type JoinShareResponse = z.infer<typeof joinShareResponseSchema>;

// ---- AI (LLD 5.3, 5.5) ----

export const AI_PROMPT_MAX = 500;

/** AI messages. They never quote the prompt (CLAUDE.md rule 23). */
export const AI_MESSAGES = {
  promptRequired: "Describe the diagram.",
  promptTooLong: `Use at most ${AI_PROMPT_MAX} characters.`,
  busy: "AI is busy, try again later.",
  unavailable: "AI is not available right now.",
  failed: "Could not create a diagram. Try again.",
  dailyLimit: "You have reached your daily limit.",
} as const;

export const aiPromptSchema = z
  .string({ error: AI_MESSAGES.promptRequired })
  .trim()
  .min(1, AI_MESSAGES.promptRequired)
  .max(AI_PROMPT_MAX, AI_MESSAGES.promptTooLong);

/**
 * GET /ai/usage, and the `details` of DAILY_LIMIT_REACHED. `resetsAt` is the next 00:00
 * UTC (the counter is per UTC day, LLD 4).
 */
export const aiUsageResponseSchema = z.object({
  used: z.number().int().min(0),
  limit: z.number().int().positive(),
  resetsAt: z.iso.datetime(),
});

export type AiUsageResponse = z.infer<typeof aiUsageResponseSchema>;

/** POST /canvases/:id/ai/generate. Unknown fields are dropped. */
export const aiGenerateBodySchema = z.object({ prompt: aiPromptSchema });

export type AiGenerateBody = z.infer<typeof aiGenerateBodySchema>;

/**
 * The generated elements (not saved: the client inserts them, task 5.6) and the usage after
 * this prompt. The server parses its own answer with it before sending (LLD 5.5).
 */
export const aiGenerateResponseSchema = z.object({
  elements: z.array(canvasElementSchema),
  usage: aiUsageResponseSchema.pick({ used: true, limit: true }),
});

export type AiGenerateResponse = z.infer<typeof aiGenerateResponseSchema>;
