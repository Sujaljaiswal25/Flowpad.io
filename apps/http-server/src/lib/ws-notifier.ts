import { INTERNAL_PATHS, INTERNAL_SECRET_HEADER, type InternalMembersChanged } from "@repo/common";
import type { Logger } from "pino";

// Tells the WS server about membership changes and deleted canvases (LLD 6.8). An
// optimization only: the WS server re-checks membership on every join, so a lost call
// never breaks access rules. Called AFTER the database change commits, and it never fails
// the request (CLAUDE.md rule 20).

/** The WS server is on the same host: anything slower is treated as down. */
export const NOTIFY_TIMEOUT_MS = 2000;

export type WsNotifier = {
  /** Resolves when done or given up; never rejects. */
  membersChanged(body: InternalMembersChanged): Promise<void>;
  canvasDeleted(canvasId: string): Promise<void>;
};

type NotifierOptions = {
  /** WS_INTERNAL_URL. */
  baseUrl: string;
  /** INTERNAL_SECRET: sent as a header, never logged. */
  secret: string;
  logger: Logger;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
};

/** Does nothing (unit tests without a WS server). */
export const noopWsNotifier: WsNotifier = {
  membersChanged: async () => undefined,
  canvasDeleted: async () => undefined,
};

export function createWsNotifier({
  baseUrl,
  secret,
  logger,
  fetch = globalThis.fetch,
  timeoutMs = NOTIFY_TIMEOUT_MS,
}: NotifierOptions): WsNotifier {
  async function post(path: string, body: { canvasId: string; userId?: string }) {
    // Ids only: never the secret, the URL's query or an error message (it could echo a header).
    const ids = { path, canvasId: body.canvasId, userId: body.userId };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(new URL(path, baseUrl), {
        method: "POST",
        headers: { "content-type": "application/json", [INTERNAL_SECRET_HEADER]: secret },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) logger.warn({ ...ids, status: res.status }, "WS notification failed");
    } catch (error) {
      const errorName = error instanceof Error ? error.name : "UnknownError";
      logger.warn({ ...ids, errorName }, "WS notification failed");
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    membersChanged: (body) => post(INTERNAL_PATHS.membersChanged, body),
    canvasDeleted: (canvasId) => post(INTERNAL_PATHS.canvasDeleted, { canvasId }),
  };
}
