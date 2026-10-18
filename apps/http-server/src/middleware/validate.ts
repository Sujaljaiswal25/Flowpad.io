import { toValidationDetails } from "@repo/common";
import type { RequestHandler, Response } from "express";
import type { z } from "zod";
import { AppError } from "../lib/app-error.js";

type Source = "body" | "params" | "query";

/**
 * Parses `req[source]` with a shared zod schema and replaces it with the parsed value.
 * Express 5 makes `req.query` a getter, so parsed query values go to `res.locals.query`
 * (read them with `validatedQuery`). Failures are VALIDATION_ERROR with path and message
 * per issue, never the submitted values. A non-JSON body is not parsed (req.body is
 * undefined), so JSON is enforced here too.
 */
export function validate(schema: z.ZodType, source: Source): RequestHandler {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(
        new AppError(
          "VALIDATION_ERROR",
          400,
          `Invalid request ${source}.`,
          toValidationDetails(result.error),
        ),
      );
      return;
    }
    if (source === "query") res.locals.query = result.data;
    else req[source] = result.data as never;
    next();
  };
}

/** The query parsed by `validate(schema, "query")`: `validatedQuery<typeof schema>(res)`. */
export function validatedQuery<S extends z.ZodType>(res: Response): z.output<S> {
  return res.locals.query as z.output<S>;
}
