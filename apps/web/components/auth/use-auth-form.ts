"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { ApiError, NETWORK_ERROR_MESSAGE } from "../../lib/api";
import {
  errorsFromApiError,
  firstInvalidField,
  validateForm,
  type FormErrors,
} from "../../lib/auth/form-errors";

type Options<F extends string, S extends z.ZodType> = {
  fields: readonly F[];
  schema: S;
  /** Sends the validated data. Throws ApiError on failure. */
  submit: (data: z.output<S>) => Promise<void>;
};

const noErrors = { fieldErrors: {}, formError: null };

/**
 * Shared sign-in and sign-up form state: client validation with the shared schema, server
 * errors, one request at a time (a second Enter is ignored), and focus on the first
 * invalid field or the error summary after a failed submit. On success the button stays
 * disabled while the page navigates away.
 */
export function useAuthForm<F extends string, S extends z.ZodType>({
  fields,
  schema,
  submit,
}: Options<F, S>) {
  const [values, setValues] = useState(
    () => Object.fromEntries(fields.map((field) => [field, ""])) as Record<F, string>,
  );
  const [errors, setErrors] = useState<FormErrors<F>>(noErrors);
  const [submitting, setSubmitting] = useState(false);
  const [failures, setFailures] = useState(0);
  const inFlight = useRef(false);
  const fieldRefs = useRef<Partial<Record<F, HTMLInputElement | null>>>({});
  const summaryElement = useRef<HTMLDivElement | null>(null);

  // After a failed submit (and its render), move focus where the user needs to act.
  useEffect(() => {
    if (failures === 0) return;
    const field = firstInvalidField(fields, errors.fieldErrors);
    (field ? fieldRefs.current[field] : summaryElement.current)?.focus();
    // Only when a new failure happens, not on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failures]);

  const fail = (next: FormErrors<F>) => {
    setErrors(next);
    setFailures((count) => count + 1);
  };

  const setValue = (field: F, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      if (current.fieldErrors[field] === undefined) return current;
      const fieldErrors = { ...current.fieldErrors };
      delete fieldErrors[field];
      return { ...current, fieldErrors };
    });
  };

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight.current) return;
    const result = validateForm(schema, values, fields);
    if (!result.ok) {
      fail(result.errors);
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    setErrors(noErrors);
    try {
      await submit(result.data);
    } catch (error) {
      inFlight.current = false;
      setSubmitting(false);
      fail(
        error instanceof ApiError
          ? errorsFromApiError(error, fields)
          : { fieldErrors: {}, formError: NETWORK_ERROR_MESSAGE },
      );
    }
  };

  // Callback refs: render code never reads the ref objects themselves.
  const registerField = useCallback(
    (field: F) => (element: HTMLInputElement | null) => {
      fieldRefs.current[field] = element;
    },
    [],
  );
  const registerSummary = useCallback((element: HTMLDivElement | null) => {
    summaryElement.current = element;
  }, []);

  return { values, setValue, errors, submitting, onSubmit, registerField, registerSummary };
}
