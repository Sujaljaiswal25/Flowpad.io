import { hasRole, isCanvasId, type Role } from "@repo/common";
import type { Request, RequestHandler } from "express";
import { AppError } from "../lib/app-error.js";
import { authUser } from "./require-auth.js";

export type Membership = { canvasId: string; role: Role };

/** The caller's role on a canvas, or null if they are not a member. */
export type MembershipLookup = (canvasId: string, userId: string) => Promise<Role | null>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireRole. */
      membership?: Membership;
    }
  }
}

/** Missing canvas, malformed id and non-member all get this, so ids cannot be probed. */
export const canvasNotFound = () => new AppError("NOT_FOUND", 404, "Canvas not found.");

/**
 * `requireRole(minRole)` for routes with an `:id` canvas param, behind requireAuth. Loads the
 * caller's CanvasMember role and compares OWNER > EDITOR > VIEWER (LLD 5.1). A malformed id
 * or a non-member gets NOT_FOUND (404), a member with too low a role FORBIDDEN (403).
 */
export function createRequireRole(lookup: MembershipLookup) {
  return (minRole: Role): RequestHandler =>
    async (req, _res, next) => {
      const canvasId = req.params["id"];
      if (!isCanvasId(canvasId)) {
        next(canvasNotFound());
        return;
      }
      const role = await lookup(canvasId, authUser(req).id);
      if (!role) {
        next(canvasNotFound());
        return;
      }
      if (!hasRole(role, minRole)) {
        next(new AppError("FORBIDDEN", 403, "You do not have permission to do this."));
        return;
      }
      req.membership = { canvasId, role };
      next();
    };
}

/** The membership in a handler behind requireRole. */
export function canvasMembership(req: Request): Membership {
  if (!req.membership) throw canvasNotFound();
  return req.membership;
}
