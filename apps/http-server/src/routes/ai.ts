import type { AiUsageResponse } from "@repo/common";
import { Router, type RequestHandler } from "express";
import { authUser } from "../middleware/require-auth.js";
import type { UsageService } from "../services/usageService.js";

type AiRouterDeps = {
  usageService: UsageService;
  requireAuth: RequestHandler;
};

/** /ai (LLD 5.3). Mounted behind noStore: usage changes with every prompt. */
export function createAiRouter({ usageService, requireAuth }: AiRouterDeps): Router {
  const router = Router();
  router.use(requireAuth);

  router.get("/usage", async (req, res) => {
    const body: AiUsageResponse = await usageService.getUsage(authUser(req).id);
    res.json(body);
  });

  return router;
}
