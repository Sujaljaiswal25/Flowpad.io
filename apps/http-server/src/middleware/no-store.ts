import type { RequestHandler } from "express";

/** Auth responses carry user data and Set-Cookie: never cache them. */
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
};
