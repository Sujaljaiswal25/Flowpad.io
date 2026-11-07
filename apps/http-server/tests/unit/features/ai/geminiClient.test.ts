import { ApiError, type GenerateContentParameters } from "@google/genai";
import { AI_MESSAGES, DIAGRAM_LABEL_MAX, DIAGRAM_MAX_NODES, type DiagramSpec } from "@repo/common";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { AppError } from "../../../../src/platform/app-error.js";
import { captureLogger } from "../../../fixtures/test-app.js";
import {
  createGeminiClient,
  DIAGRAM_JSON_SCHEMA,
  GEMINI_TIMEOUT_MS,
  type GeminiSdk,
} from "../../../../src/features/ai/geminiClient.js";
import { SYSTEM_INSTRUCTION } from "../../../../src/features/ai/systemInstruction.js";

// Gemini is always a fake here: no test calls the real API.

const PROMPT = "Draw the zebra-orchid release pipeline for Project Kestrel";
const PROMPT_FRAGMENTS = [PROMPT, "zebra-orchid", "Kestrel"];
const MODEL = "gemini-3.8-flash";
const API_KEY = "test-gemini-key-0123456789";

const validSpec: DiagramSpec = {
  direction: "LR",
  nodes: [
    { id: "commit", label: "Commit", shape: "ellipse" },
    { id: "build", label: "Build", shape: "rectangle" },
  ],
  edges: [{ from: "commit", to: "build" }],
};

/** An edge to a node that does not exist: valid JSON, invalid spec. */
const invalidSpec = { ...validSpec, edges: [{ from: "commit", to: "deploy" }] };

type Reply = (params: GenerateContentParameters) => Promise<{ text?: string }>;

const answer =
  (value: unknown): Reply =>
  async () => ({ text: typeof value === "string" ? value : JSON.stringify(value) });

const fail =
  (error: unknown): Reply =>
  async () => {
    throw error;
  };

/** Never answers; rejects like fetch does when the abort signal fires. */
const hang: Reply = (params) =>
  new Promise((_resolve, reject) => {
    params.config?.abortSignal?.addEventListener("abort", () =>
      reject(new DOMException("This operation was aborted", "AbortError")),
    );
  });

/** Every log line of the test, checked for the prompt after each test. */
let logLines: string[] = [];
let consoleSpies: MockInstance[] = [];

beforeEach(() => {
  logLines = [];
  consoleSpies = (["log", "info", "warn", "error", "debug", "trace"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );
});

afterEach(() => {
  const logged = logLines.join("\n");
  for (const fragment of PROMPT_FRAGMENTS) expect(logged).not.toContain(fragment);
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function setup(replies: Reply[], { noKey = false } = {}) {
  const apiKey = noKey ? undefined : API_KEY;
  // "trace" so that even a debug line with the prompt would be caught.
  const { logger, lines } = captureLogger("trace");
  logLines = lines;
  const generateContent = vi.fn<Reply>();
  for (const reply of replies) generateContent.mockImplementationOnce(reply);
  const createSdk = vi.fn<(apiKey: string) => GeminiSdk>(() => ({ models: { generateContent } }));
  const client = createGeminiClient({ apiKey, model: MODEL, logger, createSdk });
  return { client, generateContent, createSdk, lines };
}

/** The user text of a call's `contents` (the client sends one user turn). */
function sentText(params: GenerateContentParameters | undefined): string {
  return JSON.stringify(params?.contents);
}

describe("createGeminiClient", () => {
  it("returns the validated spec and sends the prompt, instruction and JSON schema", async () => {
    const { client, generateContent, createSdk } = setup([answer(validSpec)]);
    await expect(client.generateDiagram(PROMPT)).resolves.toEqual(validSpec);

    expect(createSdk).toHaveBeenCalledExactlyOnceWith(API_KEY);
    expect(generateContent).toHaveBeenCalledOnce();
    const params = generateContent.mock.calls[0]![0];
    expect(params.model).toBe(MODEL);
    expect(sentText(params)).toContain(PROMPT);
    expect(params.config).toMatchObject({
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: "application/json",
      responseJsonSchema: DIAGRAM_JSON_SCHEMA,
    });
    expect(params.config?.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it("retries once with the validation error appended, then returns the valid spec", async () => {
    const { client, generateContent } = setup([answer(invalidSpec), answer(validSpec)]);
    await expect(client.generateDiagram(PROMPT)).resolves.toEqual(validSpec);

    expect(generateContent).toHaveBeenCalledTimes(2);
    const retry = sentText(generateContent.mock.calls[1]![0]);
    expect(retry).toContain(PROMPT);
    expect(retry).toContain('Edge to \\"deploy\\" does not match any node id');
    expect(generateContent.mock.calls[1]![0].config?.systemInstruction).toBe(SYSTEM_INSTRUCTION);
  });

  it("retries once when the answer has more nodes than zod allows", async () => {
    // The Gemini schema has no maxItems (Google rejects it), so zod enforces the limit.
    const tooMany = {
      direction: "TB",
      nodes: Array.from({ length: DIAGRAM_MAX_NODES + 1 }, (_, i) => ({
        id: `n${i}`,
        label: `Step ${i}`,
        shape: "rectangle",
      })),
      edges: [],
    };
    const { client, generateContent } = setup([answer(tooMany), answer(validSpec)]);
    await expect(client.generateDiagram(PROMPT)).resolves.toEqual(validSpec);

    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(sentText(generateContent.mock.calls[1]![0])).toContain("nodes");
  });

  it.each([
    ["not JSON", answer("Sure! Here is your diagram: {")],
    ["empty", async () => ({})],
    ["JSON of the wrong shape", answer({ nodes: "none" })],
  ])("retries when the answer is %s", async (_name, first) => {
    const { client, generateContent } = setup([first, answer(validSpec)]);
    await expect(client.generateDiagram(PROMPT)).resolves.toEqual(validSpec);
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  it("throws AI_FAILED (502) when the answer is invalid twice, after exactly two calls", async () => {
    const { client, generateContent, lines } = setup([answer(invalidSpec), answer("{}")]);
    const error = await client.generateDiagram(PROMPT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "AI_FAILED", status: 502, message: AI_MESSAGES.failed });
    expect(generateContent).toHaveBeenCalledTimes(2);
    expect(lines.join("")).toContain("invalid diagram spec");
  });

  it("times out after 20 s with AI_FAILED and no retry", async () => {
    vi.useFakeTimers();
    const { client, generateContent, lines } = setup([hang]);
    let settled = false;
    const result = client.generateDiagram(PROMPT).catch((e: unknown) => {
      settled = true;
      return e;
    });

    await vi.advanceTimersByTimeAsync(GEMINI_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ code: "AI_FAILED", status: 502 });
    expect(generateContent).toHaveBeenCalledOnce();
    expect(lines.join("")).toContain("timed out");
  });

  it("shares the 20 s between the first call and the retry", async () => {
    vi.useFakeTimers();
    const slowInvalid: Reply = () =>
      new Promise((resolve) => setTimeout(() => resolve({ text: "{}" }), 15_000));
    const { client, generateContent } = setup([slowInvalid, hang]);
    let settled = false;
    const result = client.generateDiagram(PROMPT).catch((e: unknown) => {
      settled = true;
      return e;
    });

    await vi.advanceTimersByTimeAsync(15_000);
    expect(generateContent).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(GEMINI_TIMEOUT_MS - 15_000 - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ code: "AI_FAILED", status: 502 });
  });

  it.each([
    [429, "Resource has been exhausted"],
    [503, "The model is overloaded. Please try again later."],
  ])("maps a Gemini %i to AI_BUSY (503) without a retry", async (status, message) => {
    const { client, generateContent } = setup([fail(new ApiError({ message, status }))]);
    const error = await client.generateDiagram(PROMPT).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "AI_BUSY", status: 503, message: AI_MESSAGES.busy });
    expect(generateContent).toHaveBeenCalledOnce();
  });

  it("maps a Gemini 503 on the retry call to AI_BUSY", async () => {
    const overloaded = new ApiError({ message: "The model is overloaded.", status: 503 });
    const { client, generateContent } = setup([answer(invalidSpec), fail(overloaded)]);
    const error = await client.generateDiagram(PROMPT).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "AI_BUSY", status: 503, message: AI_MESSAGES.busy });
    expect(generateContent).toHaveBeenCalledTimes(2);
  });

  const keyRejected = '{"error":{"message":"API key not valid.","reason":"API_KEY_INVALID"}}';

  it.each([
    [401, "Request had invalid authentication credentials", "GEMINI_API_KEY", "credentials"],
    [403, "Permission denied on the project", "GEMINI_API_KEY", "Permission denied"],
    [400, keyRejected, "GEMINI_API_KEY", "API key not valid"],
    [404, "models/gemini-9 is not found", "GEMINI_MODEL", "is not found"],
  ])(
    "maps a %i (bad key or model) to AI_UNAVAILABLE (503) and says which in the log",
    async (status, message, envName, sdkWords) => {
      const { client, generateContent, lines } = setup([fail(new ApiError({ message, status }))]);
      const error = await client.generateDiagram(PROMPT).catch((e: unknown) => e);

      expect(error).toMatchObject({
        code: "AI_UNAVAILABLE",
        status: 503,
        message: AI_MESSAGES.unavailable,
      });
      expect(generateContent).toHaveBeenCalledOnce();
      const logged = JSON.parse(lines.at(-1)!) as Record<string, unknown>;
      expect(logged).toMatchObject({ level: 50, model: MODEL, status });
      expect(String(logged.msg)).toContain(envName);
      // The SDK message is never logged: it is not ours and could echo the request.
      expect(lines.join("")).not.toContain(sdkWords);
    },
  );

  it.each([
    ["a Gemini 500", new ApiError({ message: "Internal error", status: 500 })],
    ["another Gemini 400", new ApiError({ message: "Invalid argument", status: 400 })],
    ["a network error", new TypeError("fetch failed")],
  ])("maps %s to AI_FAILED (502) without a retry", async (_name, thrown) => {
    const { client, generateContent } = setup([fail(thrown)]);
    const error = await client.generateDiagram(PROMPT).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "AI_FAILED", status: 502 });
    expect(generateContent).toHaveBeenCalledOnce();
  });

  it("without an API key: warns once, never builds the SDK and throws AI_UNAVAILABLE", async () => {
    const { client, createSdk, generateContent, lines } = setup([], { noKey: true });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("GEMINI_API_KEY");

    const error = await client.generateDiagram(PROMPT).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: "AI_UNAVAILABLE", status: 503 });
    expect(createSdk).not.toHaveBeenCalled();
    expect(generateContent).not.toHaveBeenCalled();
  });

  /** The error body Gemini sends, as the SDK puts it in `ApiError.message`. */
  const googleBody = (status: string, message: string) =>
    JSON.stringify({ error: { code: 400, message, status } });

  it.each([
    [
      "a normal error body",
      googleBody("INVALID_ARGUMENT", "Request contains an invalid argument."),
      "INVALID_ARGUMENT",
    ],
    [
      "a streamed error body",
      `got status: 400. ${googleBody("INVALID_ARGUMENT", "Bad")}`,
      "INVALID_ARGUMENT",
    ],
    ["a body that is not JSON", "Invalid argument", "UNPARSED"],
    ["a status that is not an enum name", googleBody("Bad Request", "Bad"), "UNPARSED"],
    ["a status that echoes the prompt", googleBody(PROMPT, "Bad"), "UNPARSED"],
    [
      "a message that echoes the prompt",
      googleBody("INVALID_ARGUMENT", `Bad: ${PROMPT}`),
      "INVALID_ARGUMENT",
    ],
  ])("logs Google's error status from %s, never the message", async (_name, message, expected) => {
    const { client, lines } = setup([fail(new ApiError({ message, status: 400 }))]);
    await expect(client.generateDiagram(PROMPT)).rejects.toMatchObject({ code: "AI_FAILED" });

    const logged = JSON.parse(lines.at(-1)!) as Record<string, unknown>;
    expect(logged).toMatchObject({ model: MODEL, status: 400, googleStatus: expected });
    const all = lines.join("");
    expect(all).not.toContain("invalid argument");
    expect(all).not.toContain("Bad");
    for (const fragment of PROMPT_FRAGMENTS) expect(all).not.toContain(fragment);
  });

  it("never logs the prompt, even when Gemini's answer or error echoes it", async () => {
    // Duplicate ids built from the prompt make the zod messages quote it.
    const echo = {
      direction: "TB",
      nodes: [
        { id: PROMPT, label: "A", shape: "rectangle" },
        { id: PROMPT, label: "B", shape: "rectangle" },
      ],
      edges: [],
    };
    const invalidTwice = setup([answer(echo), answer(echo)]);
    await invalidTwice.client.generateDiagram(PROMPT).catch(() => undefined);
    const echoedError = setup([
      fail(new ApiError({ message: `Bad request: ${PROMPT}`, status: 500 })),
    ]);
    await echoedError.client.generateDiagram(PROMPT).catch(() => undefined);
    const thrownError = setup([fail(new Error(`socket closed while sending ${PROMPT}`))]);
    await thrownError.client.generateDiagram(PROMPT).catch(() => undefined);

    const logged = [invalidTwice.lines, echoedError.lines, thrownError.lines].flat();
    expect(logged.length).toBeGreaterThanOrEqual(3);
    logLines = logged; // checked by afterEach, like every other test
  });
});

describe("DIAGRAM_JSON_SCHEMA", () => {
  // The keywords responseJsonSchema supports (GenerateContentConfig docs, @google/genai 2.30).
  const SUPPORTED = new Set([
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

  function keywords(schema: unknown, found = new Set<string>()): Set<string> {
    if (typeof schema !== "object" || schema === null) return found;
    for (const [key, value] of Object.entries(schema)) {
      found.add(key);
      if (key === "properties" || key === "$defs") {
        for (const child of Object.values(value as object)) keywords(child, found);
      } else if (Array.isArray(value)) {
        for (const child of value) keywords(child, found);
      } else {
        keywords(value, found);
      }
    }
    return found;
  }

  it("uses only keywords Gemini supports", () => {
    expect([...keywords(DIAGRAM_JSON_SCHEMA)].filter((key) => !SUPPORTED.has(key))).toEqual([]);
  });

  it("has no maxItems anywhere: Google rejects large ones with 400 INVALID_ARGUMENT", () => {
    expect(keywords(DIAGRAM_JSON_SCHEMA).has("maxItems")).toBe(false);
  });

  it("keeps the shape of the zod schema", () => {
    expect(DIAGRAM_JSON_SCHEMA).toMatchObject({
      type: "object",
      required: ["direction", "nodes", "edges"],
      properties: {
        direction: { enum: ["TB", "LR"] },
        nodes: {
          minItems: 1,
          items: {
            required: ["id", "label", "shape"],
            properties: {
              label: { description: `At most ${DIAGRAM_LABEL_MAX} characters.` },
              shape: { enum: ["rectangle", "diamond", "ellipse"] },
            },
          },
        },
        edges: {
          items: {
            required: ["from", "to"],
            properties: { label: { description: `At most ${DIAGRAM_LABEL_MAX} characters.` } },
          },
        },
      },
    });
  });
});
