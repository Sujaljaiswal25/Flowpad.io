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
