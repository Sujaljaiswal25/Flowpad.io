import { INTERNAL_PATHS, INTERNAL_SECRET_HEADER } from "@repo/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { captureLogger } from "../../fixtures/test-app.js";
import { createWsNotifier, NOTIFY_TIMEOUT_MS } from "../../../src/platform/ws-notifier.js";

const SECRET = "internal-secret-internal-secret-0123456789";
const BASE = "http://127.0.0.1:8081";
const CANVAS = "cmb1x2y3z0000abcd1234efgh";
const USER = "cuseraaaaaaaaaaaaaaaaaaaa";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

type FetchArgs = [string | URL, RequestInit];

function setup(fetchImpl: (...args: FetchArgs) => Promise<Response>) {
  const { logger, lines } = captureLogger();
  const fetch = vi.fn(fetchImpl);
  const notifier = createWsNotifier({
    baseUrl: BASE,
    secret: SECRET,
    logger,
    fetch: fetch as unknown as typeof globalThis.fetch,
  });
  return { notifier, fetch, lines };
}

const ok = async () => new Response(null, { status: 204 });

describe("createWsNotifier", () => {
  it("posts members-changed with the secret header and the JSON body", async () => {
    const { notifier, fetch } = setup(ok);
    await notifier.membersChanged({ canvasId: CANVAS, userId: USER, role: "VIEWER" });
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}${INTERNAL_PATHS.membersChanged}`);
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers);
    expect(headers.get(INTERNAL_SECRET_HEADER)).toBe(SECRET);
    expect(headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      canvasId: CANVAS,
      userId: USER,
      role: "VIEWER",
    });
  });

  it("posts canvas-deleted", async () => {
    const { notifier, fetch } = setup(ok);
    await notifier.canvasDeleted(CANVAS);
    const [url, init] = fetch.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}${INTERNAL_PATHS.canvasDeleted}`);
    expect(JSON.parse(String(init.body))).toEqual({ canvasId: CANVAS });
  });

  it("gives up after the timeout and resolves (never rejects)", async () => {
    const { notifier, lines } = setup(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new DOMException("The operation was aborted.", "AbortError")),
          );
        }),
    );
    let settled = false;
    const done = notifier.canvasDeleted(CANVAS).then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(NOTIFY_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await done;
    expect(settled).toBe(true);
    expect(lines.join("")).toContain("WS notification failed");
  });

  it("swallows network errors and non-2xx answers, logging ids only", async () => {
    const failing = setup(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(failing.notifier.canvasDeleted(CANVAS)).resolves.toBeUndefined();
    const refused = setup(async () => new Response("nope", { status: 401 }));
    await expect(
      refused.notifier.membersChanged({ canvasId: CANVAS, userId: USER, removed: true }),
    ).resolves.toBeUndefined();
    const logged = JSON.parse(refused.lines.at(-1)!) as Record<string, unknown>;
    expect(logged).toMatchObject({ canvasId: CANVAS, userId: USER, status: 401 });
  });

  it("never logs the secret, even when the error message contains it", async () => {
    const { notifier, lines } = setup(async (_url, init) => {
      const header = new Headers(init.headers).get(INTERNAL_SECRET_HEADER);
      throw new Error(`connect failed with header ${header}`, { cause: new Error(String(header)) });
    });
    await notifier.membersChanged({ canvasId: CANVAS, userId: USER, removed: true });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join("\n")).not.toContain(SECRET);
    expect(lines.join("\n")).not.toContain(SECRET.slice(0, 16));
  });
});
