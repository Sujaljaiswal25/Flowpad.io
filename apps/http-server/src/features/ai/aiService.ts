import {
  AI_MESSAGES,
  aiGenerateResponseSchema,
  type AiGenerateResponse,
  type CanvasElement,
  type DiagramSpec,
  type ErrorCode,
} from "@repo/common";
import type { Logger } from "pino";
import type { GeminiClient } from "./geminiClient.js";
import { AppError } from "../../platform/app-error.js";
import type { UsageService } from "./usageService.js";

// The generate flow (LLD 5.5). The prompt and the model output are never stored or logged
// (CLAUDE.md rules 23, 25): failures are logged by error name only, and only the fixed AI
// errors reach the client.

/** DiagramSpec -> elements. `specToElements` in production; tests swap it. */
export type AiLayout = (spec: DiagramSpec) => CanvasElement[];

type AiServiceDeps = {
  usageService: Pick<UsageService, "reserve" | "refund">;
  geminiClient: GeminiClient;
  layout: AiLayout;
  logger: Logger;
};

/** The only errors that reach the client as they are. Their messages are fixed. */
const PASS_THROUGH = new Set<ErrorCode>([
  "AI_FAILED",
  "AI_BUSY",
  "AI_UNAVAILABLE",
  "DAILY_LIMIT_REACHED",
]);

const errorName = (error: unknown) => (error instanceof Error ? error.name : typeof error);

export function createAiService({ usageService, geminiClient, layout, logger }: AiServiceDeps) {
  /** Anything else (its message may quote the prompt or a label) becomes a generic AI_FAILED. */
  function clientError(error: unknown): AppError {
    if (error instanceof AppError && PASS_THROUGH.has(error.code)) return error;
    logger.error({ errorName: errorName(error) }, "AI generation failed");
    return new AppError("AI_FAILED", 502, AI_MESSAGES.failed);
  }

  return {
    /**
     * Reserves a slot BEFORE Gemini is called (reserve errors such as DAILY_LIMIT_REACHED
     * pass through, with nothing to refund). Everything after the reserve is inside the try;
     * the ONE refund is in the finally, for the reserved day, on every failure.
     */
    async generate(userId: string, prompt: string): Promise<AiGenerateResponse> {
      const reservation = await usageService.reserve(userId);
      let succeeded = false;
      try {
        // TODO(hardening): a client disconnect cancels nothing, so a success spends the slot
        // and the result is lost. Pass an AbortSignal from res.on("close") into this call, so
        // a disconnect stops it and refunds the slot (LLD 5.5).
        const spec = await geminiClient.generateDiagram(prompt);
        const response = aiGenerateResponseSchema.parse({
          elements: layout(spec),
          usage: { used: reservation.used, limit: reservation.limit },
        });
        succeeded = true;
        return response;
      } catch (error) {
        throw clientError(error);
      } finally {
        if (!succeeded) {
          try {
            await usageService.refund(userId, reservation.date);
          } catch (refundError) {
            // The client still gets the original error.
            logger.error({ errorName: errorName(refundError) }, "AI usage refund failed");
          }
        }
      }
    },
  };
}

export type AiService = ReturnType<typeof createAiService>;
