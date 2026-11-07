import { aiGenerateBodySchema, type AiGenerateBody, type AiGenerateResponse } from "@repo/common";
import { Router, type RequestHandler } from "express";
import { authUser } from "../../platform/auth/require-auth.js";
import { createRequireRole, type MembershipLookup } from "../../platform/auth/require-role.js";
import { validate } from "../../platform/http/validate.js";
import type { AiService } from "./aiService.js";

type AiGenerateRouterDeps = {
  aiService: AiService;
  findRole: MembershipLookup;
  requireAuth: RequestHandler;
  /** Per-user limit: 10 per minute by default. */
  aiGenerateRateLimiter: RequestHandler;
};

/**
 * /canvases/:id/ai (LLD 5.3, 5.5), EDITOR or above. Mounted behind noStore. The prompt and
 * the answer are never logged (pino-http logs no bodies) and the elements are never saved
 * here: the client inserts them (task 5.6).
 */
export function createAiGenerateRouter({
  aiService,
  findRole,
  requireAuth,
  aiGenerateRateLimiter,
}: AiGenerateRouterDeps): Router {
  const router = Router({ mergeParams: true });
  const requireEditor = createRequireRole(findRole)("EDITOR");
  router.use(requireAuth);

  // requireRole runs before validate: a non-member gets 404 whatever the body.
  router.post(
    "/generate",
    requireEditor,
    aiGenerateRateLimiter,
    validate(aiGenerateBodySchema, "body"),
    async (req, res) => {
      const { prompt } = req.body as AiGenerateBody;
      const body: AiGenerateResponse = await aiService.generate(authUser(req).id, prompt);
      res.json(body);
    },
  );

  return router;
}
