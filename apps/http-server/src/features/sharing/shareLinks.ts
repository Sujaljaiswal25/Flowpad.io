import {
  checkShareExpiry,
  createShareLinkBodySchema,
  type CreateShareLinkBody,
  type ShareLinkListResponse,
  type ShareLinkResponse,
} from "@repo/common";
import { Router, type RequestHandler } from "express";
import { AppError } from "../../platform/app-error.js";
import {
  canvasMembership,
  createRequireRole,
  type MembershipLookup,
} from "../../platform/auth/require-role.js";
import { validate } from "../../platform/http/validate.js";
import type { ShareLinkService } from "./shareLinkService.js";

type ShareLinksRouterDeps = {
  shareLinkService: ShareLinkService;
  findRole: MembershipLookup;
  requireAuth: RequestHandler;
  /** Per-user limit on creating or resetting links. */
  shareLinkRateLimiter: RequestHandler;
  now: () => Date;
};

/**
 * /canvases/:id/share-links, OWNER only (LLD 5.3). Responses hold link tokens: they are
 * never logged (pino-http logs no bodies) and are sent with Cache-Control: no-store.
 */
export function createShareLinksRouter({
  shareLinkService,
  findRole,
  requireAuth,
  shareLinkRateLimiter,
  now,
}: ShareLinksRouterDeps): Router {
  const router = Router({ mergeParams: true });
  const requireOwner = createRequireRole(findRole)("OWNER");
  router.use(requireAuth);

  /** The expiry checks that need the server clock: 400 like the schema. */
  const checkExpiry: RequestHandler = (req, _res, next) => {
    const message = checkShareExpiry((req.body as CreateShareLinkBody).expiresAt, now());
    if (!message) next();
    else {
      next(
        new AppError("VALIDATION_ERROR", 400, "Invalid request body.", {
          issues: [{ path: "expiresAt", message }],
        }),
      );
    }
  };

  router.get("/", requireOwner, async (req, res) => {
    const body: ShareLinkListResponse = {
      links: await shareLinkService.list(canvasMembership(req).canvasId),
    };
    res.json(body);
  });

  // 201 when a new token was issued (new link, reset, expired one replaced), 200 when the
  // live link for the role is returned unchanged.
  router.post(
    "/",
    requireOwner,
    shareLinkRateLimiter,
    validate(createShareLinkBodySchema, "body"),
    checkExpiry,
    async (req, res) => {
      const { link, created } = await shareLinkService.createOrGet(
        canvasMembership(req).canvasId,
        req.body as CreateShareLinkBody,
      );
      const body: ShareLinkResponse = link;
      res.status(created ? 201 : 200).json(body);
    },
  );

  // Revoking stops new joins only; people who already joined stay members (LLD 4).
  router.delete("/:linkId", requireOwner, async (req, res) => {
    await shareLinkService.revoke(canvasMembership(req).canvasId, String(req.params["linkId"]));
    res.status(204).end();
  });

  return router;
}
