import type { RequestHandler } from "express";
import { AppError } from "../lib/app-error.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF check (LLD 10) for every non-GET request: if an Origin header is present it must
 * equal WEB_ORIGIN (`Origin: null` is rejected too). A missing Origin is allowed, for
 * non-browser tools: browsers send Origin on cross-origin POST/PUT/PATCH/DELETE, and the
 * session cookie is SameSite=Lax, so it is not sent on cross-site POSTs anyway.
 */
export function originCheck(webOrigin: string): RequestHandler {
  return (req, _res, next) => {
    const origin = req.headers.origin;
    if (SAFE_METHODS.has(req.method) || origin === undefined || origin === webOrigin) {
      next();
      return;
    }
    next(new AppError("FORBIDDEN", 403, "Origin not allowed."));
  };
}
