import {
  createCanvasBodySchema,
  renameCanvasBodySchema,
  type CanvasDetailResponse,
  type CanvasListResponse,
  type CanvasResponse,
  type CreateCanvasBody,
  type RenameCanvasBody,
} from "@repo/common";
import { Router, type RequestHandler } from "express";
import { authUser } from "../middleware/require-auth.js";
import { canvasMembership, createRequireRole } from "../middleware/require-role.js";
import { validate } from "../middleware/validate.js";
import type { CanvasService } from "../services/canvasService.js";

type CanvasesRouterDeps = { canvasService: CanvasService; requireAuth: RequestHandler };

/** Canvas CRUD (LLD 5.3). The logic lives in canvasService; roles in requireRole. */
export function createCanvasesRouter({ canvasService, requireAuth }: CanvasesRouterDeps): Router {
  const router = Router();
  const requireRole = createRequireRole(canvasService.findRole);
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

  router.delete("/:id", requireRole("OWNER"), async (req, res) => {
    await canvasService.remove(canvasMembership(req).canvasId);
    // TODO(phase 4): notify the WS server (wsNotifier) so the open room closes.
    res.status(204).end();
  });

  return router;
}
