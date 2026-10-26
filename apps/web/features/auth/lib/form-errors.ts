import { toValidationDetails, validationDetailsSchema } from "@repo/common";
import type { z } from "zod";
import type { ApiError } from "@/shared/api/api";

// Turns client-side zod failures and server errors into what a form shows: one message
// per field (the first one) and an optional form-level message.

export type FormErrors<F extends string> = {
  fieldErrors: Partial<Record<F, string>>;
  formError: string | null;
};

type Issue = { path: string; message: string };

function fromIssues<F extends string>(issues: Issue[], fields: readonly F[]): FormErrors<F> {
  const fieldErrors: Partial<Record<F, string>> = {};
  let formError: string | null = null;
  for (const { path, message } of issues) {
    const field = fields.find((name) => name === path.split(".")[0]);
    if (field) fieldErrors[field] ??= message;
    else formError ??= message;
  }
  return { fieldErrors, formError };
}

export function validateForm<S extends z.ZodType, F extends string>(
  schema: S,
  values: Record<F, string>,
  fields: readonly F[],
): { ok: true; data: z.output<S> } | { ok: false; errors: FormErrors<F> } {
  const result = schema.safeParse(values);
  if (result.success) return { ok: true, data: result.data };
  return { ok: false, errors: fromIssues(toValidationDetails(result.error).issues, fields) };
}

export function errorsFromApiError<F extends string>(
  error: ApiError,
  fields: readonly F[],
): FormErrors<F> {
  if (error.code === "VALIDATION_ERROR") {
    const details = validationDetailsSchema.safeParse(error.details);
    if (details.success && details.data.issues.length > 0) {
      return fromIssues(details.data.issues, fields);
    }
  }
  return { fieldErrors: {}, formError: error.message };
}

/** The first field (in form order) with an error, for moving focus after a failed submit. */
export function firstInvalidField<F extends string>(
  fields: readonly F[],
  fieldErrors: Partial<Record<F, string>>,
): F | null {
  return fields.find((field) => fieldErrors[field] !== undefined) ?? null;
}
