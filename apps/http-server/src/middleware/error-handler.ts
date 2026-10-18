import type { ApiError } from "@repo/common";
import type { ErrorRequestHandler } from "express";
import type { Logger } from "pino";
import { AppError } from "../lib/app-error.js";

const INTERNAL_MESSAGE = "Something went wrong.";

/** Errors from express.json (body-parser) carry a `type` and a 4xx `status`. */
function isBodyParserError(error: unknown): error is { type: string; status: number } {
  if (typeof error !== "object" || error === null) return false;
  const { type, status } = error as { type?: unknown; status?: unknown };
  return typeof type === "string" && typeof status === "number" && status >= 400 && status < 500;
}

function knownError(error: unknown): AppError | null {
  if (error instanceof AppError) return error;
  if (!isBodyParserError(error)) return null;
  if (error.type === "entity.too.large") {
    return new AppError("PAYLOAD_TOO_LARGE", 413, "Request body is too large (1 MB max).");
  }
  return new AppError("VALIDATION_ERROR", 400, "Invalid request body.");
}

/**
 * What gets logged for an unexpected error. Prisma messages can quote the query (emails,
 * password hashes), so Prisma errors are logged by name and code only. A thrown non-Error
 * could hold anything, so only its type is logged.
 */
function errorForLog(error: unknown): object {
  if (!(error instanceof Error)) return { thrownType: typeof error };
  if (error.name.startsWith("PrismaClient")) {
    const { code } = error as Error & { code?: unknown };
    return { type: error.name, code };
  }
  return error;
}

/**
 * Sends every error as `{ error: { code, message, details? } }` (LLD 5.4). Anything that is
 * not an AppError (including non-Error throws) is logged and sent as a generic INTERNAL:
 * never its message or stack.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error, req, res, next) => {
    // Too late to send a body: let Express close the connection.
    if (res.headersSent) return next(error);

    let appError = knownError(error);
    if (!appError) {
      (req.log ?? logger).error({ err: errorForLog(error) }, "Unhandled error");
      appError = new AppError("INTERNAL", 500, INTERNAL_MESSAGE);
    }

    const body: ApiError = { error: { code: appError.code, message: appError.message } };
    if (appError.details !== undefined) body.error.details = appError.details;
    res.status(appError.status).json(body);
  };
}
