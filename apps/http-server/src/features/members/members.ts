import {
  changeMemberRoleBodySchema,
  checkRemoval,
  checkRoleChange,
  isUserId,
  type ChangeMemberRoleBody,
  type MemberListResponse,
  type MemberResponse,
} from "@repo/common";
import { Router, type Request, type RequestHandler } from "express";
import { AppError } from "../../platform/app-error.js";
import type { WsNotifier } from "../../platform/ws-notifier.js";
import { authUser } from "../../platform/auth/require-auth.js";
import {
  canvasMembership,
  createRequireRole,
  type MembershipLookup,
} from "../../platform/auth/require-role.js";
import { validate } from "../../platform/http/validate.js";
import type { MembersService } from "./membersService.js";

type MembersRouterDeps = {
  membersService: MembersService;
  findRole: MembershipLookup;
  requireAuth: RequestHandler;
  wsNotifier: WsNotifier;
};

const memberNotFound = () => new AppError("NOT_FOUND", 404, "Member not found.");

/**
 * /canvases/:id/members (LLD 5.3, task 4.5). Any member lists; the OWNER changes roles and
 * removes members; any other member can remove only themselves (leave). The WS server is
 * told after each committed change (fire-and-forget: it never fails or slows the request).
 */
export function createMembersRouter({
  membersService,
  findRole,
  requireAuth,
  wsNotifier,
}: MembersRouterDeps): Router {
  const router = Router({ mergeParams: true });
  const requireRole = createRequireRole(findRole);
  router.use(requireAuth);

  /** The target member's id and role; 404 for a malformed id or a non-member. */
  async function target(req: Request) {
    const userId = req.params["userId"];
    if (!isUserId(userId)) throw memberNotFound();
    const role = await findRole(canvasMembership(req).canvasId, userId);
    if (!role) throw memberNotFound();
    return { userId, role };
  }

  router.get("/", requireRole("VIEWER"), async (req, res) => {
    const body: MemberListResponse = {
      members: await membersService.list(canvasMembership(req).canvasId),
    };
    res.json(body);
  });

  // requireRole runs first: a non-member gets 404 and a non-owner 403 whatever the body.
  router.patch(
    "/:userId",
    requireRole("OWNER"),
    validate(changeMemberRoleBodySchema, "body"),
    async (req, res) => {
      const { canvasId, role: actorRole } = canvasMembership(req);
      const { role } = req.body as ChangeMemberRoleBody;
      const member = await target(req);
      const check = checkRoleChange({ actorRole, targetRole: member.role });
      if (!check.ok) throw new AppError("FORBIDDEN", check.status, check.message);
      if (member.role === role) {
        const current = await membersService.get(canvasId, member.userId);
        if (!current) throw memberNotFound();
        const body: MemberResponse = { member: current };
        res.json(body);
        return;
      }
      const updated = await membersService.setRole(canvasId, member.userId, role);
      if (!updated) throw memberNotFound();
      void wsNotifier.membersChanged({ canvasId, userId: member.userId, role });
      const body: MemberResponse = { member: updated };
      res.json(body);
    },
  );

  router.delete("/:userId", requireRole("VIEWER"), async (req, res) => {
    const { canvasId, role: actorRole } = canvasMembership(req);
    const member = await target(req);
    const check = checkRemoval({
      actorId: authUser(req).id,
      actorRole,
      targetId: member.userId,
      targetRole: member.role,
    });
    if (!check.ok) throw new AppError("FORBIDDEN", check.status, check.message);
    if (!(await membersService.remove(canvasId, member.userId))) throw memberNotFound();
    // Also for a member who left: their other tabs close with 4403.
    void wsNotifier.membersChanged({ canvasId, userId: member.userId, removed: true });
    res.status(204).end();
  });

  return router;
}
