import {
  aiGenerateResponseSchema,
  aiUsageResponseSchema,
  apiErrorSchema,
  canvasDetailResponseSchema,
  canvasListResponseSchema,
  canvasResponseSchema,
  joinShareResponseSchema,
  memberListResponseSchema,
  memberResponseSchema,
  shareLinkListResponseSchema,
  shareLinkResponseSchema,
  userResponseSchema,
  wsTicketResponseSchema,
  type AiGenerateBody,
  type ChangeMemberRoleBody,
  type CreateCanvasBody,
  type CreateShareLinkBody,
  type ErrorCode,
  type RenameCanvasBody,
  type SigninBody,
  type SignupBody,
  type ThumbnailBody,
} from "@repo/common";
import type { z } from "zod";

// Typed client for the HTTP API (LLD 5.3). JSON in and out, the session cookie via
// credentials: "include", responses checked with the shared schemas. The base URL is
// passed in (lib/api-client.ts uses config), so this file is testable without env.

export type ClientErrorCode = ErrorCode | "NETWORK_ERROR";

export const NETWORK_ERROR_MESSAGE = "Can't reach the server. Check your connection and try again.";
const UNEXPECTED_MESSAGE = "Something went wrong. Please try again.";

/** Retry-After is never trusted beyond this. */
const MAX_RETRY_AFTER_MS = 10 * 60_000;

/** A Retry-After header (seconds, or an HTTP date) in ms from `now`; undefined if absent or bad. */
export function parseRetryAfter(
  value: string | null,
  now: number = Date.now(),
): number | undefined {
  if (value === null) return undefined;
  const text = value.trim();
  let ms: number;
  if (/^\d+$/.test(text)) ms = Number(text) * 1000;
  else {
    const at = Date.parse(text);
    if (!/[a-z]/i.test(text) || Number.isNaN(at)) return undefined;
    ms = Math.max(0, at - now);
  }
  return Math.min(ms, MAX_RETRY_AFTER_MS);
}

export class ApiError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  readonly details: unknown;
  /** From the Retry-After header of a 429 or 503, when the server sent one. */
  retryAfterMs?: number;

  constructor(code: ClientErrorCode, status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

type Fetch = (input: string, init: RequestInit) => Promise<Response>;
type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

const canvasPath = (id: string) => `/canvases/${encodeURIComponent(id)}`;

export function createApi(baseUrl: string, fetchImpl: Fetch = (input, init) => fetch(input, init)) {
  const base = baseUrl.replace(/\/+$/, "");

  async function send(
    method: Method,
    path: string,
    body?: unknown,
    extra: Pick<RequestInit, "referrerPolicy"> = {},
  ): Promise<Response> {
    const init: RequestInit = { method, credentials: "include", cache: "no-store", ...extra };
    if (body !== undefined) {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(body);
    }
    let response: Response;
    try {
      response = await fetchImpl(`${base}${path}`, init);
    } catch {
      throw new ApiError("NETWORK_ERROR", 0, NETWORK_ERROR_MESSAGE);
    }
    if (!response.ok) {
      const parsed = apiErrorSchema.safeParse(await readJson(response));
      if (!parsed.success) throw new ApiError("INTERNAL", response.status, UNEXPECTED_MESSAGE);
      const { code, message, details } = parsed.data.error;
      const error = new ApiError(code, response.status, message, details);
      const retryAfterMs = parseRetryAfter(response.headers.get("Retry-After"));
      if (retryAfterMs !== undefined) error.retryAfterMs = retryAfterMs;
      throw error;
    }
    return response;
  }

  async function request<S extends z.ZodType>(
    method: Method,
    path: string,
    schema: S,
    body?: unknown,
    extra?: Pick<RequestInit, "referrerPolicy">,
  ): Promise<z.output<S>> {
    const response = await send(method, path, body, extra);
    const parsed = schema.safeParse(await readJson(response));
    if (!parsed.success) throw new ApiError("INTERNAL", response.status, UNEXPECTED_MESSAGE);
    return parsed.data;
  }

  async function requestEmpty(method: Method, path: string, body?: unknown): Promise<void> {
    await send(method, path, body);
  }

  return {
    signup: (body: SignupBody) => request("POST", "/auth/signup", userResponseSchema, body),
    signin: (body: SigninBody) => request("POST", "/auth/signin", userResponseSchema, body),
    signout: () => requestEmpty("POST", "/auth/signout"),
    me: () => request("GET", "/auth/me", userResponseSchema),
    wsTicket: () => request("POST", "/auth/ws-ticket", wsTicketResponseSchema),
    listCanvases: () => request("GET", "/canvases", canvasListResponseSchema),
    createCanvas: (body: CreateCanvasBody) =>
      request("POST", "/canvases", canvasResponseSchema, body),
    getCanvas: (id: string) => request("GET", canvasPath(id), canvasDetailResponseSchema),
    renameCanvas: (id: string, body: RenameCanvasBody) =>
      request("PATCH", canvasPath(id), canvasResponseSchema, body),
    deleteCanvas: (id: string) => requestEmpty("DELETE", canvasPath(id)),
    putThumbnail: (id: string, body: ThumbnailBody) =>
      requestEmpty("PUT", `${canvasPath(id)}/thumbnail`, body),
    listShareLinks: (id: string) =>
      request("GET", `${canvasPath(id)}/share-links`, shareLinkListResponseSchema),
    createShareLink: (id: string, body: CreateShareLinkBody) =>
      request("POST", `${canvasPath(id)}/share-links`, shareLinkResponseSchema, body),
    revokeShareLink: (id: string, linkId: string) =>
      requestEmpty("DELETE", `${canvasPath(id)}/share-links/${encodeURIComponent(linkId)}`),
    listMembers: (id: string) =>
      request("GET", `${canvasPath(id)}/members`, memberListResponseSchema),
    changeMemberRole: (id: string, userId: string, body: ChangeMemberRoleBody) =>
      request(
        "PATCH",
        `${canvasPath(id)}/members/${encodeURIComponent(userId)}`,
        memberResponseSchema,
        body,
      ),
    /** Removes a member (owner), or leaves (your own id). */
    removeMember: (id: string, userId: string) =>
      requestEmpty("DELETE", `${canvasPath(id)}/members/${encodeURIComponent(userId)}`),
    /** The token is in the path: never send the page URL along as a Referer (rule 19). */
    joinShare: (token: string) =>
      request(
        "POST",
        `/share/${encodeURIComponent(token)}/join`,
        joinShareResponseSchema,
        undefined,
        { referrerPolicy: "no-referrer" },
      ),
    /** The prompt goes only in the body: never in the URL, never stored or logged (rule 23). */
    generateDiagram: (id: string, prompt: string) =>
      request("POST", `${canvasPath(id)}/ai/generate`, aiGenerateResponseSchema, {
        prompt,
      } satisfies AiGenerateBody),
    getAiUsage: () => request("GET", "/ai/usage", aiUsageResponseSchema),
  };
}

export type Api = ReturnType<typeof createApi>;
