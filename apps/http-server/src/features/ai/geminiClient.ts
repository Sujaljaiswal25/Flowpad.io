import { ApiError, GoogleGenAI, type GenerateContentParameters } from "@google/genai";
import { AI_MESSAGES, diagramSpecSchema, type DiagramSpec } from "@repo/common";
import type { Logger } from "pino";
import { z } from "zod";
import { AppError } from "../../platform/app-error.js";
import { SYSTEM_INSTRUCTION } from "./systemInstruction.js";

// Turns a prompt into a validated DiagramSpec (LLD 5.5). The prompt is never stored or
// logged (CLAUDE.md rule 23). Log lines carry the model, HTTP status, Google's error status
// (an enum name such as INVALID_ARGUMENT) and error name only:
// never the prompt, Gemini's answer, zod messages about it or an SDK error message, since
// any of them can echo the prompt.

/** One deadline for the first call and the retry together (LLD 5.5). */
export const GEMINI_TIMEOUT_MS = 20_000;

/** At most this many validation problems go back to Gemini on the retry. */
const RETRY_ISSUE_LIMIT = 10;

/** A 400 that means the key is wrong (Gemini sends 400 API_KEY_INVALID, not 401). */
const KEY_REJECTED = /API_KEY_INVALID|API key not valid/i;

/** Google's error status is an enum name such as INVALID_ARGUMENT. */
const GOOGLE_STATUS = /^[A-Z_]+$/;

/** The part of the SDK this client uses, so tests can pass a fake. */
export type GeminiSdk = {
  models: {
    generateContent(params: GenerateContentParameters): Promise<{ text?: string | undefined }>;
  };
};

export type GeminiClient = {
  /**
   * `prompt` is already validated with `aiPromptSchema`. Throws `AppError` with
   * AI_UNAVAILABLE, AI_BUSY or AI_FAILED.
   */
  generateDiagram(prompt: string): Promise<DiagramSpec>;
};

type GeminiClientOptions = {
  /** GEMINI_API_KEY. Missing: AI is off and every call throws AI_UNAVAILABLE. Never logged. */
  apiKey: string | undefined;
  /** GEMINI_MODEL. */
  model: string;
  logger: Logger;
  createSdk?: (apiKey: string) => GeminiSdk;
  timeoutMs?: number;
};

// The JSON Schema keywords responseJsonSchema supports (GenerateContentConfig docs).
const GEMINI_KEYWORDS = new Set([
  "$id",
  "$defs",
  "$ref",
  "$anchor",
  "type",
  "format",
  "title",
  "description",
  "enum",
  "items",
  "prefixItems",
  "minItems",
  "maxItems",
  "minimum",
  "maximum",
  "anyOf",
  "oneOf",
  "properties",
  "additionalProperties",
  "required",
  "propertyOrdering",
]);

type JsonSchema = Record<string, unknown>;

/**
 * Keeps the keywords Gemini supports, walking `properties` and `items` (all the spec
 * uses). A string length limit becomes a description; zod still enforces it afterwards.
 * maxItems is dropped too: Google rejects large maxItems on arrays of objects with
 * 400 INVALID_ARGUMENT (schema too complex to serve), so zod enforces those limits.
 */
function toGeminiSchema(schema: JsonSchema): JsonSchema {
  const result: JsonSchema = {};
  for (const [key, value] of Object.entries(schema)) {
    if (!GEMINI_KEYWORDS.has(key) || key === "maxItems") continue;
    if (key === "properties") {
      result[key] = Object.fromEntries(
        Object.entries(value as Record<string, JsonSchema>).map(([name, child]) => [
          name,
          toGeminiSchema(child),
        ]),
      );
    } else if (key === "items") {
      result[key] = toGeminiSchema(value as JsonSchema);
    } else {
      result[key] = value;
    }
  }
  if (typeof schema.maxLength === "number") {
    result.description = `At most ${schema.maxLength} characters.`;
  }
  return result;
}

/** The structured output schema, generated from the shared zod schema. */
export const DIAGRAM_JSON_SCHEMA = toGeminiSchema(z.toJSONSchema(diagramSpecSchema) as JsonSchema);

/** A valid spec, or the problem to send back to Gemini on the retry. */
function check(text: string | undefined): { spec: DiagramSpec } | { problem: string } {
  if (!text) return { problem: "The answer was empty." };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { problem: "The answer was not valid JSON." };
  }
  const result = diagramSpecSchema.safeParse(json);
  if (result.success) return { spec: result.data };
  const issues = result.error.issues
    .slice(0, RETRY_ISSUE_LIMIT)
    .map((issue) => `- ${issue.path.join(".") || "(root)"}: ${issue.message}`);
  return { problem: ["The diagram spec was invalid:", ...issues].join("\n") };
}

/**
 * Google's error status from the SDK error message (the JSON error body, sometimes after a
 * prefix), or "UNPARSED". Only this enum name is logged, never the message, which can echo
 * the prompt.
 */
function googleStatus(message: string): string {
  const start = message.indexOf("{");
  if (start === -1) return "UNPARSED";
  try {
    const body = JSON.parse(message.slice(start)) as { error?: { status?: unknown } };
    const status = body.error?.status;
    return typeof status === "string" && GOOGLE_STATUS.test(status) ? status : "UNPARSED";
  } catch {
    return "UNPARSED";
  }
}

const aiFailed = () => new AppError("AI_FAILED", 502, AI_MESSAGES.failed);
const aiUnavailable = () => new AppError("AI_UNAVAILABLE", 503, AI_MESSAGES.unavailable);

export function createGeminiClient({
  apiKey,
  model,
  logger,
  createSdk = (key) => new GoogleGenAI({ apiKey: key }),
  timeoutMs = GEMINI_TIMEOUT_MS,
}: GeminiClientOptions): GeminiClient {
  if (!apiKey) logger.warn("GEMINI_API_KEY is not set: AI is off (AI_UNAVAILABLE)");
  const sdk = apiKey ? createSdk(apiKey) : undefined;

  /** Logs why a call failed and picks the error the client gets. */
  function callFailed(error: unknown, timedOut: boolean): AppError {
    if (timedOut) {
      logger.warn({ model, timeoutMs }, "Gemini call timed out");
      return aiFailed();
    }
    if (error instanceof ApiError) {
      const log = { model, status: error.status, googleStatus: googleStatus(error.message) };
      // 429: rate limit. 503 UNAVAILABLE: Google is overloaded. Both: try again later.
      if (error.status === 429 || error.status === 503) {
        logger.warn(log, "Gemini is busy (rate limit or overloaded)");
        return new AppError("AI_BUSY", 503, AI_MESSAGES.busy);
      }
      if (
        error.status === 401 ||
        error.status === 403 ||
        (error.status === 400 && KEY_REJECTED.test(error.message))
      ) {
        logger.error(log, "Gemini rejected the API key: check GEMINI_API_KEY");
        return aiUnavailable();
      }
      if (error.status === 404) {
        logger.error(log, "Gemini model not found: check GEMINI_MODEL");
        return aiUnavailable();
      }
      logger.error(log, "Gemini call failed");
      return aiFailed();
    }
    const errorName = error instanceof Error ? error.name : "UnknownError";
    logger.error({ model, errorName }, "Gemini call failed");
    return aiFailed();
  }

  async function generateDiagram(prompt: string): Promise<DiagramSpec> {
    if (!sdk) throw aiUnavailable();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    const call = async (contents: string) => {
      try {
        const response = await sdk.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction: SYSTEM_INSTRUCTION,
            responseMimeType: "application/json",
            responseJsonSchema: DIAGRAM_JSON_SCHEMA,
            abortSignal: controller.signal,
          },
        });
        return response.text;
      } catch (error) {
        throw callFailed(error, controller.signal.aborted);
      }
    };

    try {
      const first = check(await call(prompt));
      if ("spec" in first) return first.spec;
      logger.warn({ model }, "Gemini returned an invalid diagram spec, retrying once");
      const retry = `${prompt}\n\nYour previous answer could not be used. ${first.problem}\nReturn a corrected diagram spec.`;
      const second = check(await call(retry));
      if ("spec" in second) return second.spec;
      logger.warn({ model }, "Gemini returned an invalid diagram spec twice");
      throw aiFailed();
    } finally {
      clearTimeout(timer);
    }
  }

  return { generateDiagram };
}
