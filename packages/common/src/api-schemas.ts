import { z } from "zod";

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
