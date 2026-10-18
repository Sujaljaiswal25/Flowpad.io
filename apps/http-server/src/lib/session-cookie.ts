import type { CookieOptions, Response } from "express";
import { SESSION_TTL_SECONDS } from "./jwt.js";

/** The httpOnly session cookie (LLD 5.2). Never readable from JavaScript. */
export const SESSION_COOKIE = "token";

/** `secure` is true in production (config.NODE_ENV). */
export function sessionCookieOptions(secure: boolean): CookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure,
    maxAge: SESSION_TTL_SECONDS * 1000,
  };
}

export function setSessionCookie(res: Response, token: string, secure: boolean): void {
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(secure));
}

/** Same name, path and flags as when set, or the browser keeps the cookie. */
export function clearSessionCookie(res: Response, secure: boolean): void {
  const options = sessionCookieOptions(secure);
  delete options.maxAge;
  res.clearCookie(SESSION_COOKIE, options);
}
