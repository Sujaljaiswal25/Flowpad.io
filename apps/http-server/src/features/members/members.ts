import {
  changeMemberRoleBodySchema,
  type ChangeMemberRoleBody,
  type MemberListResponse,
  type MemberResponse,
} from "@repo/common";
import { Router, type RequestHandler } from "express";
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
};

/**
 * /canvases/:id/members (LLD 5.3, task 4.5). Any member lists; the OWNER changes roles and
 * removes members; any other member can remove only themselves (leave). The rules and the
 * WS notify are in membersService.
 */
export function createMembersRouter({
  membersService,
  findRole,
  requireAuth,
}: MembersRouterDeps): Router {
  const router = Router({ mergeParams: true });
  const requireRole = createRequireRole(findRole);
  router.use(requireAuth);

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
      const member = await membersService.changeRole({
        canvasId,
        actorRole,
        targetUserId: req.params["userId"],
        role,
      });
      const body: MemberResponse = { member };
      res.json(body);
    },
  );

  router.delete("/:userId", requireRole("VIEWER"), async (req, res) => {
    const { canvasId, role: actorRole } = canvasMembership(req);
    await membersService.remove({
      canvasId,
      actorId: authUser(req).id,
      actorRole,
      targetUserId: req.params["userId"],
    });
    res.status(204).end();
  });

  return router;
}
