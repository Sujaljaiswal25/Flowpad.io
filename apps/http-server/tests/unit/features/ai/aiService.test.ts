import { AI_MESSAGES, type CanvasElement, type DiagramSpec } from "@repo/common";
import { specToElements } from "@repo/common/diagram-layout";
import { describe, expect, it } from "vitest";
import type { GeminiClient } from "../../../../src/features/ai/geminiClient.js";
import { AppError } from "../../../../src/platform/app-error.js";
import { captureLogger } from "../../../fixtures/test-app.js";
import { createAiService, type AiLayout } from "../../../../src/features/ai/aiService.js";
import type { Reservation } from "../../../../src/features/ai/usageService.js";

// The generate flow (LLD 5.5) with a fake usage service and a fake Gemini client: one
// refund per failure after the reserve, none otherwise, and nothing about the prompt or the
// model output in errors or logs.

const PROMPT = "PURPLE-PROMPT-SECRET login flow";
const LABEL = "ZEBRA-LABEL";
const SPEC: DiagramSpec = {
  direction: "TB",
  nodes: [
    { id: "a", label: `${LABEL} start`, shape: "ellipse" },
    { id: "b", label: "Check", shape: "diamond" },
  ],
  edges: [{ from: "a", to: "b", label: "next" }],
};
/** Not today: the refund must use the reservation's date. */
const RESERVATION: Reservation = {
  date: "2026-10-23",
  used: 4,
  limit: 15,
  resetsAt: "2026-10-24T00:00:00.000Z",
};

type Setup = {
  reserve?: () => Promise<Reservation>;
  refund?: () => Promise<void>;
  generateDiagram?: GeminiClient["generateDiagram"];
  layout?: AiLayout;
};

function setup({
  reserve = async () => RESERVATION,
  refund = async () => {},
  generateDiagram = async () => SPEC,
  layout = specToElements,
}: Setup = {}) {
  const calls: string[] = [];
  const refunds: { userId: string; date: string }[] = [];
  const { logger, lines } = captureLogger("debug");
  const service = createAiService({
    usageService: {
      reserve: async (userId) => {
        calls.push(`reserve:${userId}`);
        return reserve();
      },
      refund: async (userId, date) => {
        calls.push("refund");
        refunds.push({ userId, date });
        return refund();
      },
    },
    geminiClient: {
      generateDiagram: async (prompt) => {
        calls.push("gemini");
        return generateDiagram(prompt);
      },
    },
    layout,
    logger,
  });
  const fail = () =>
    service.generate("user-1", PROMPT).then(
      () => {
        throw new Error("expected a failure");
      },
      (error: unknown) => error as AppError,
    );
  return { service, calls, refunds, lines, fail };
}

const noSecrets = (text: string) => {
  expect(text).not.toContain("PURPLE-PROMPT-SECRET");
  expect(text).not.toContain(LABEL);
};

describe("aiService.generate", () => {
  it("reserves BEFORE calling Gemini, returns elements and usage, and never refunds", async () => {
    const { service, calls, refunds, lines } = setup();
    const result = await service.generate("user-1", PROMPT);

    expect(calls).toEqual(["reserve:user-1", "gemini"]);
    expect(refunds).toHaveLength(0);
    expect(result.usage).toEqual({ used: 4, limit: 15 });
    expect(result.elements.map((e) => e.type)).toEqual(["ellipse", "diamond", "arrow"]);
    noSecrets(lines.join("\n"));
  });

  it("DAILY_LIMIT_REACHED from reserve passes through: no Gemini call, no refund", async () => {
    const limit = new AppError("DAILY_LIMIT_REACHED", 429, AI_MESSAGES.dailyLimit);
    const { fail, calls, refunds } = setup({
      reserve: async () => {
        throw limit;
      },
    });
    expect(await fail()).toBe(limit);
    expect(calls).toEqual(["reserve:user-1"]);
    expect(refunds).toHaveLength(0);
  });

  it.each([
    ["AI_FAILED", 502, AI_MESSAGES.failed],
    ["AI_BUSY", 503, AI_MESSAGES.busy],
    ["AI_UNAVAILABLE", 503, AI_MESSAGES.unavailable],
  ] as const)("passes %s from Gemini through and refunds once", async (code, status, message) => {
    const thrown = new AppError(code, status, message);
    const { fail, refunds } = setup({
      generateDiagram: async () => {
        throw thrown;
      },
    });
    expect(await fail()).toBe(thrown);
    expect(refunds).toEqual([{ userId: "user-1", date: "2026-10-23" }]);
  });

  it("a plain Error becomes a generic AI_FAILED, logged by name only, refunded once", async () => {
    const { fail, refunds, lines } = setup({
      generateDiagram: async (prompt) => {
        throw new TypeError(`boom ${prompt}`);
      },
    });
    const error = await fail();
    expect(error).toBeInstanceOf(AppError);
    expect([error.code, error.status, error.message]).toEqual([
      "AI_FAILED",
      502,
      AI_MESSAGES.failed,
    ]);
    expect(error.details).toBeUndefined();
    expect(refunds).toHaveLength(1);
    expect(lines.some((line) => line.includes('"errorName":"TypeError"'))).toBe(true);
    noSecrets(lines.join("\n"));
  });

  it("any other AppError (message with the prompt) becomes a generic AI_FAILED", async () => {
    const { fail, refunds, lines } = setup({
      generateDiagram: async (prompt) => {
        throw new AppError("VALIDATION_ERROR", 400, `bad ${prompt}`, { prompt });
      },
    });
    const error = await fail();
    expect([error.code, error.status, error.message]).toEqual([
      "AI_FAILED",
      502,
      AI_MESSAGES.failed,
    ]);
    expect(error.details).toBeUndefined();
    noSecrets(JSON.stringify({ message: error.message, details: error.details }));
    expect(refunds).toHaveLength(1);
    noSecrets(lines.join("\n"));
  });

  it("a non-Error throw becomes AI_FAILED and is refunded once", async () => {
    const { fail, refunds } = setup({
      generateDiagram: async () => {
        throw PROMPT;
      },
    });
    expect((await fail()).code).toBe("AI_FAILED");
    expect(refunds).toHaveLength(1);
  });

  it("a layout that throws becomes AI_FAILED and is refunded once", async () => {
    const { fail, refunds, lines } = setup({
      layout: () => {
        throw new RangeError(`layout ${LABEL}`);
      },
    });
    expect((await fail()).code).toBe("AI_FAILED");
    expect(refunds).toHaveLength(1);
    noSecrets(lines.join("\n"));
  });

  it("a layout that returns an invalid element fails the response schema: AI_FAILED, one refund", async () => {
    const { fail, refunds, lines } = setup({
      layout: (spec) => {
        const [first, ...rest] = specToElements(spec);
        return [{ ...first, width: Number.NaN } as CanvasElement, ...rest];
      },
    });
    expect((await fail()).code).toBe("AI_FAILED");
    expect(refunds).toHaveLength(1);
    noSecrets(lines.join("\n"));
  });

  it("DAILY_LIMIT_REACHED thrown after the reserve still passes through, refunded once", async () => {
    const limit = new AppError("DAILY_LIMIT_REACHED", 429, AI_MESSAGES.dailyLimit);
    const { fail, refunds } = setup({
      generateDiagram: async () => {
        throw limit;
      },
    });
    expect(await fail()).toBe(limit);
    expect(refunds).toHaveLength(1);
  });

  it("a refund that fails is logged by name only and keeps the original error", async () => {
    const busy = new AppError("AI_BUSY", 503, AI_MESSAGES.busy);
    const { fail, refunds, lines } = setup({
      generateDiagram: async () => {
        throw busy;
      },
      refund: async () => {
        throw new Error(`database said ${PROMPT}`);
      },
    });
    expect(await fail()).toBe(busy);
    expect(refunds).toHaveLength(1);
    const refundLine = lines.find((line) => line.includes("refund"));
    expect(refundLine).toContain('"errorName":"Error"');
    noSecrets(lines.join("\n"));
  });
});
