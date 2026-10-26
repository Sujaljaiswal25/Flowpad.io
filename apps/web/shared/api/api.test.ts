import { describe, expect, it, vi } from "vitest";
import { ApiError, createApi, NETWORK_ERROR_MESSAGE, parseRetryAfter } from "./api";

const BASE = "http://localhost:4000/api/v1";
const user = { id: "u1", name: "Ada", email: "ada@example.com", avatar: null };

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("api client", () => {
  it("sends JSON with credentials and parses the response with the shared schema", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(201, { user, extra: "ignored" }));
    const api = createApi(BASE, fetchImpl);
    const result = await api.signup({
      name: "Ada",
      email: "ada@example.com",
      password: "pw-12345",
    });
    expect(result).toEqual({ user });

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth/signup`);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(init.cache).toBe("no-store");
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init.body))).toEqual({
      name: "Ada",
      email: "ada@example.com",
      password: "pw-12345",
    });
  });

  it("handles 204 without a body", async () => {
    const api = createApi(BASE, async () => new Response(null, { status: 204 }));
    await expect(api.signout()).resolves.toBeUndefined();
  });

  it("GETs /auth/me without a body or content type", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { user }));
    await createApi(BASE, fetchImpl).me();
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });

  it("turns the server error shape into ApiError", async () => {
    const api = createApi(BASE, async () =>
      jsonResponse(409, {
        error: { code: "EMAIL_TAKEN", message: "An account with this email already exists." },
      }),
    );
    const error = await api
      .signup({ name: "A", email: "a@b.co", password: "12345678" })
      .catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      code: "EMAIL_TAKEN",
      status: 409,
      message: "An account with this email already exists.",
    });
  });

  it("keeps validation details", async () => {
    const details = { issues: [{ path: "email", message: "Enter a valid email address." }] };
    const api = createApi(BASE, async () =>
      jsonResponse(400, { error: { code: "VALIDATION_ERROR", message: "Invalid", details } }),
    );
    const error = await api.signin({ email: "a@b.co", password: "x" }).catch((e) => e);
    expect(error.details).toEqual(details);
  });

  it("maps an unreadable error body to INTERNAL with the status", async () => {
    const api = createApi(
      BASE,
      async () => new Response("<html>Bad gateway</html>", { status: 502 }),
    );
    const error = await api.me().catch((e) => e);
    expect(error).toMatchObject({ code: "INTERNAL", status: 502 });
  });

  it("maps a response that does not match the schema to INTERNAL", async () => {
    const api = createApi(BASE, async () => jsonResponse(200, { user: { id: 1 } }));
    const error = await api.me().catch((e) => e);
    expect(error).toMatchObject({ code: "INTERNAL", status: 200 });
  });

  it("maps a failed fetch to NETWORK_ERROR with a friendly message", async () => {
    const api = createApi(BASE, async () => {
      throw new TypeError("Failed to fetch");
    });
    const error = await api.signin({ email: "a@b.co", password: "x" }).catch((e) => e);
    expect(error).toMatchObject({
      code: "NETWORK_ERROR",
      status: 0,
      message: NETWORK_ERROR_MESSAGE,
    });
    expect(NETWORK_ERROR_MESSAGE).toMatch(/^Can't reach the server/);
  });

  it("calls the canvas routes with the right method, path and body", async () => {
    const meta = {
      id: "cmb1x2y3z0000abcd1234efgh",
      title: "Plan",
      thumbnail: null,
      createdAt: "2026-10-18T10:00:00.000Z",
      updatedAt: "2026-10-18T10:00:00.000Z",
    };
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === "DELETE" || init.method === "PUT")
        return new Response(null, { status: 204 });
      if (init.method === "GET") return jsonResponse(200, { canvases: [] });
      return jsonResponse(init.method === "POST" ? 201 : 200, { canvas: meta });
    });
    const api = createApi(BASE, fetchImpl);
    await expect(api.listCanvases()).resolves.toEqual({ canvases: [] });
    await expect(api.createCanvas({})).resolves.toEqual({ canvas: meta });
    await expect(api.renameCanvas(meta.id, { title: "New" })).resolves.toEqual({ canvas: meta });
    await expect(api.deleteCanvas(meta.id)).resolves.toBeUndefined();
    await expect(api.putThumbnail(meta.id, { dataUrl: null })).resolves.toBeUndefined();

    const calls = (fetchImpl.mock.calls as unknown as [string, RequestInit][]).map(
      ([url, init]) => [init.method, url.slice(BASE.length), init.body],
    );
    expect(calls).toEqual([
      ["GET", "/canvases", undefined],
      ["POST", "/canvases", "{}"],
      ["PATCH", `/canvases/${meta.id}`, '{"title":"New"}'],
      ["DELETE", `/canvases/${meta.id}`, undefined],
      ["PUT", `/canvases/${meta.id}/thumbnail`, '{"dataUrl":null}'],
    ]);
  });

  it("encodes the canvas id in the path", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    await createApi(BASE, fetchImpl).deleteCanvas("../auth/me");
    const [url] = fetchImpl.mock.calls[0] as unknown as [string];
    expect(url).toBe(`${BASE}/canvases/..%2Fauth%2Fme`);
  });

  it("calls the share link and join routes with the right method, path and body", async () => {
    const token = "A".repeat(43);
    const link = {
      id: "l1",
      token,
      url: `http://localhost:3000/join/${token}`,
      role: "VIEWER",
      expiresAt: null,
    };
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === "DELETE") return new Response(null, { status: 204 });
      if (init.method === "GET") return jsonResponse(200, { links: [link] });
      if (url.endsWith("/join")) return jsonResponse(200, { canvasId: "c1", role: "EDITOR" });
      return jsonResponse(201, link);
    });
    const api = createApi(BASE, fetchImpl);
    await expect(api.listShareLinks("c1")).resolves.toEqual({ links: [link] });
    await expect(api.createShareLink("c1", { role: "VIEWER" })).resolves.toEqual(link);
    await expect(
      api.createShareLink("c1", { role: "EDITOR", reset: true, expiresAt: null }),
    ).resolves.toEqual(link);
    await expect(api.revokeShareLink("c1", "l1")).resolves.toBeUndefined();
    await expect(api.joinShare(token)).resolves.toEqual({ canvasId: "c1", role: "EDITOR" });

    const calls = (fetchImpl.mock.calls as unknown as [string, RequestInit][]).map(
      ([url, init]) => [init.method, url.slice(BASE.length), init.body],
    );
    expect(calls).toEqual([
      ["GET", "/canvases/c1/share-links", undefined],
      ["POST", "/canvases/c1/share-links", '{"role":"VIEWER"}'],
      ["POST", "/canvases/c1/share-links", '{"role":"EDITOR","reset":true,"expiresAt":null}'],
      ["DELETE", "/canvases/c1/share-links/l1", undefined],
      ["POST", `/share/${token}/join`, undefined],
    ]);
  });

  it("sends the join request without a Referer and encodes the token", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { canvasId: "c1", role: "VIEWER" }));
    await createApi(BASE, fetchImpl).joinShare("a/../b");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/share/a%2F..%2Fb/join`);
    expect(init.referrerPolicy).toBe("no-referrer");
  });

  it("POSTs the prompt to the canvas generate route and parses the answer", async () => {
    const answer = { elements: [], usage: { used: 4, limit: 15 } };
    const fetchImpl = vi.fn(async () => jsonResponse(200, answer));
    const result = await createApi(BASE, fetchImpl).generateDiagram("c/1", "CI/CD flow");
    expect(result).toEqual(answer);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/canvases/c%2F1/ai/generate`);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ prompt: "CI/CD flow" });
  });

  it("an answer that fails the shared schema is INTERNAL", async () => {
    const fetchImpl = async () => jsonResponse(200, { elements: [{ id: 1 }], usage: {} });
    const error = await createApi(BASE, fetchImpl)
      .generateDiagram("c1", "flow")
      .catch((e: unknown) => e);
    expect((error as ApiError).code).toBe("INTERNAL");
  });

  it("a daily limit 429 keeps its usage details", async () => {
    const details = { used: 15, limit: 15, resetsAt: "2026-10-25T00:00:00.000Z" };
    const fetchImpl = async () =>
      jsonResponse(429, {
        error: {
          code: "DAILY_LIMIT_REACHED",
          message: "You have reached your daily limit.",
          details,
        },
      });
    const error = await createApi(BASE, fetchImpl)
      .generateDiagram("c1", "flow")
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("DAILY_LIMIT_REACHED");
    expect((error as ApiError).details).toEqual(details);
  });

  it("GETs /ai/usage", async () => {
    const usage = { used: 3, limit: 15, resetsAt: "2026-10-25T00:00:00.000Z" };
    const fetchImpl = vi.fn(async () => jsonResponse(200, usage));
    await expect(createApi(BASE, fetchImpl).getAiUsage()).resolves.toEqual(usage);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/ai/usage`);
    expect(init.method).toBe("GET");
  });
});

describe("Retry-After", () => {
  it("parses seconds and HTTP dates, ignores anything else, caps at 10 minutes", () => {
    const now = Date.parse("2026-10-21T10:00:00Z");
    expect(parseRetryAfter("12", now)).toBe(12_000);
    expect(parseRetryAfter("0", now)).toBe(0);
    expect(parseRetryAfter("Wed, 21 Oct 2026 10:00:30 GMT", now)).toBe(30_000);
    expect(parseRetryAfter("Wed, 21 Oct 2026 09:59:00 GMT", now)).toBe(0);
    expect(parseRetryAfter("99999", now)).toBe(600_000);
    expect(parseRetryAfter(null, now)).toBeUndefined();
    expect(parseRetryAfter("soon", now)).toBeUndefined();
    expect(parseRetryAfter("-5", now)).toBeUndefined();
  });

  it("a 429 carries the server's Retry-After on the ApiError", async () => {
    const api = createApi(
      BASE,
      async () =>
        new Response(
          JSON.stringify({ error: { code: "RATE_LIMITED", message: "Too many requests." } }),
          { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "7" } },
        ),
    );
    const error = await api.wsTicket().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(429);
    expect((error as ApiError).retryAfterMs).toBe(7000);
  });
});
