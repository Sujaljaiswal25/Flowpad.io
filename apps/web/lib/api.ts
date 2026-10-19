import {
  apiErrorSchema,
  canvasDetailResponseSchema,
  canvasListResponseSchema,
  canvasResponseSchema,
  userResponseSchema,
  wsTicketResponseSchema,
  type CreateCanvasBody,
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

export class ApiError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  readonly details: unknown;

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

  async function send(method: Method, path: string, body?: unknown): Promise<Response> {
    const init: RequestInit = { method, credentials: "include", cache: "no-store" };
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
      throw new ApiError(code, response.status, message, details);
    }
    return response;
  }

  async function request<S extends z.ZodType>(
    method: Method,
    path: string,
    schema: S,
    body?: unknown,
  ): Promise<z.output<S>> {
    const response = await send(method, path, body);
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
  };
}

export type Api = ReturnType<typeof createApi>;
