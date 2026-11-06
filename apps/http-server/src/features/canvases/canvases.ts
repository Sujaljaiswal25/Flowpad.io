import {
  createCanvasBodySchema,
  renameCanvasBodySchema,
  thumbnailBodySchema,
  type CanvasDetailResponse,
  type CanvasListResponse,
  type CanvasResponse,
  type CreateCanvasBody,
  type RenameCanvasBody,
  type ThumbnailBody,
} from "@repo/common";
import { Router, type RequestHandler } from "express";
import { AppError } from "../../platform/app-error.js";
import { checkThumbnailDataUrl } from "./thumbnail.js";
import { authUser } from "../../platform/auth/require-auth.js";
import {
  canvasMembership,
  createRequireRole,
  type MembershipLookup,
} from "../../platform/auth/require-role.js";
import { validate } from "../../platform/http/validate.js";
import type { WsNotifier } from "../../platform/ws-notifier.js";
import type { CanvasService } from "./canvasService.js";

type CanvasesRouterDeps = {
  canvasService: CanvasService;
  findRole: MembershipLookup;
  requireAuth: RequestHandler;
  /** Per-user limit on PUT /:id/thumbnail. */
  thumbnailRateLimiter: RequestHandler;
  wsNotifier: WsNotifier;
};

/** The image checks the schema cannot do (prefix, base64, signature): 400 like the schema. */
const checkThumbnail: RequestHandler = (req, _res, next) => {
  const { dataUrl } = req.body as ThumbnailBody;
  const check = dataUrl === null ? ({ ok: true } as const) : checkThumbnailDataUrl(dataUrl);
  if (check.ok) next();
  else {
    next(
      new AppError("VALIDATION_ERROR", 400, "Invalid request body.", {
        issues: [{ path: "dataUrl", message: check.message }],
      }),
    );
  }
};

/** Canvas CRUD (LLD 5.3). The logic lives in canvasService; roles in requireRole. */
export function createCanvasesRouter({
  canvasService,
  findRole,
  requireAuth,
  thumbnailRateLimiter,
  wsNotifier,
}: CanvasesRouterDeps): Router {
  const router = Router();
  const requireRole = createRequireRole(findRole);
  router.use(requireAuth);

  // TODO(hardening): a per-user write rate limit on POST /canvases (phase 6).
  router.post("/", validate(createCanvasBodySchema, "body"), async (req, res) => {
    const { title } = req.body as CreateCanvasBody;
    const body: CanvasResponse = { canvas: await canvasService.create(authUser(req).id, title) };
    res.status(201).json(body);
  });

  router.get("/", async (req, res) => {
    const body: CanvasListResponse = {
      canvases: await canvasService.listForUser(authUser(req).id),
    };
    res.json(body);
  });

  // requireRole runs before validate: a non-member gets 404 whatever the body.
  router.get("/:id", requireRole("VIEWER"), async (req, res) => {
    const { canvasId, role } = canvasMembership(req);
    const body: CanvasDetailResponse = { canvas: await canvasService.get(canvasId), role };
    res.json(body);
  });

  router.patch(
    "/:id",
    requireRole("OWNER"),
    validate(renameCanvasBodySchema, "body"),
    async (req, res) => {
      const { title } = req.body as RenameCanvasBody;
      const canvas = await canvasService.rename(canvasMembership(req).canvasId, title);
      const body: CanvasResponse = { canvas };
      res.json(body);
    },
  );

  // Size: the schema's own 100 KB cap on the whole data URL (not only the 1 MB body limit).
  router.put(
    "/:id/thumbnail",
    requireRole("EDITOR"),
    thumbnailRateLimiter,
    validate(thumbnailBodySchema, "body"),
    checkThumbnail,
    async (req, res) => {
      const { dataUrl } = req.body as ThumbnailBody;
      await canvasService.setThumbnail(canvasMembership(req).canvasId, dataUrl);
      res.status(204).end();
    },
  );

  router.delete("/:id", requireRole("OWNER"), async (req, res) => {
    const { canvasId } = canvasMembership(req);
    await canvasService.remove(canvasId);
    // After the delete committed: the open room closes its clients with 4404 (never saved).
    void wsNotifier.canvasDeleted(canvasId);
    res.status(204).end();
  });

  return router;
}
