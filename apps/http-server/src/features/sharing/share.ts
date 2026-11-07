import type { JoinShareResponse } from "@repo/common";
import { Router, type RequestHandler } from "express";
import { authUser } from "../../platform/auth/require-auth.js";
import type { ShareLinkService } from "./shareLinkService.js";

type ShareRouterDeps = { shareLinkService: ShareLinkService; requireAuth: RequestHandler };

/**
 * POST /share/:token/join (LLD 5.3). The IP limit and no-store are mounted in app.ts. A
 * signed-out caller gets 401 before the token is looked at, so tokens cannot be probed
 * without an account. The token is in the URL: the logger redacts it (platform/logger.ts).
 */
export function createShareRouter({ shareLinkService, requireAuth }: ShareRouterDeps): Router {
  const router = Router();

  router.post("/:token/join", requireAuth, async (req, res) => {
    const body: JoinShareResponse = await shareLinkService.join(
      String(req.params["token"]),
      authUser(req).id,
    );
    res.json(body);
  });

  return router;
}
