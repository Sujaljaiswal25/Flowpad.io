// Development only, not part of the test suite. Needs `pnpm dev` running (HTTP server, WS
// server and the database). Signs up a throwaway user on the HTTP server, creates a
// canvas, gets a real WS ticket, joins the canvas on the WS server, sends one element and
// waits for `saved`. Then the members check (task 4.5): a second user joins through a share
// link and connects; the owner removes them, and their socket must close with 4403 within
// about 1 second; their reconnect must be refused (4404). Deletes the canvas at the end
// unless --keep is passed.
//
// Run from apps/ws-server:
//   npx tsx scripts/smoke.ts [--api http://localhost:4000/api/v1] [--ws ws://localhost:8080/ws]
//                            [--origin http://localhost:3000] [--keep]
import { createElement, serverMessageSchema, type ServerMessage } from "@repo/common";
import { WebSocket } from "ws";

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? (process.argv[index + 1] ?? fallback) : fallback;
}

const API = arg("api", "http://localhost:4000/api/v1");
const WS = arg("ws", "ws://localhost:8080/ws");
const ORIGIN = arg("origin", "http://localhost:3000");
const KEEP = process.argv.includes("--keep");
const TIMEOUT_MS = 10_000;

/** REMOVED -> 4403 must arrive this fast after the owner's DELETE returns. */
const REMOVAL_CLOSE_MS = 1000;

type Api = <T>(method: string, path: string, body?: unknown) => Promise<T>;

/** One signed-in user: their own cookie. */
function session(): Api {
  let cookie = "";
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { Origin: ORIGIN, Cookie: cookie, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get("set-cookie");
    if (setCookie) cookie = setCookie.split(";")[0] ?? "";
    if (!response.ok) throw new Error(`${method} ${path} failed with ${response.status}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  };
}

const api = session();

/** Connects with a fresh ticket and joins; resolves once room_state arrived. */
async function joinedSocket(as: Api, canvasId: string): Promise<WebSocket> {
  const { ticket } = await as<{ ticket: string }>("POST", "/auth/ws-ticket");
  const ws = new WebSocket(`${WS}?ticket=${encodeURIComponent(ticket)}`, { origin: ORIGIN });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out joining")), TIMEOUT_MS);
    ws.on("open", () => ws.send(JSON.stringify({ type: "join_room", payload: { canvasId } })));
    ws.on("message", (data) => {
      if ((JSON.parse(String(data)) as { type: string }).type !== "room_state") return;
      clearTimeout(timer);
      resolve();
    });
    ws.on("close", (code) => reject(new Error(`Closed with ${code} before room_state`)));
    ws.on("error", reject);
  });
  return ws;
}

/** Resolves with the close code (and whether error REMOVED came first). */
function closeOf(ws: WebSocket): Promise<{ code: number; removedFirst: boolean }> {
  let removed = false;
  ws.on("message", (data) => {
    const message = JSON.parse(String(data)) as { type: string; payload: { code?: string } };
    if (message.type === "error" && message.payload.code === "REMOVED") removed = true;
  });
  return new Promise((resolve) =>
    ws.on("close", (code) => resolve({ code, removedFirst: removed })),
  );
}

async function membersCheck(canvasId: string) {
  const member = session();
  const email = `smoke-member-${Date.now()}@example.com`;
  const { user } = await member<{ user: { id: string } }>("POST", "/auth/signup", {
    name: "WS smoke member",
    email,
    password: "smoke-test-password",
  });
  const link = await api<{ token: string }>("POST", `/canvases/${canvasId}/share-links`, {
    role: "EDITOR",
  });
  await member("POST", `/share/${link.token}/join`);
  step("a second user joined through an edit link");
  const ws = await joinedSocket(member, canvasId);
  step("the second user is connected");
  const closed = closeOf(ws);
  await api("DELETE", `/canvases/${canvasId}/members/${user.id}`);
  const removedAt = Date.now();
  const outcome = await Promise.race([
    closed,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), REMOVAL_CLOSE_MS)),
  ]);
  if (!outcome)
    throw new Error(`The removed member's socket was still open after ${REMOVAL_CLOSE_MS} ms`);
  if (outcome.code !== 4403)
    throw new Error(`The removed member's socket closed with ${outcome.code}`);
  if (!outcome.removedFirst) throw new Error("No error REMOVED before the 4403 close");
  step(`removed member closed with 4403 after ${Date.now() - removedAt} ms`);
  try {
    await joinedSocket(member, canvasId);
    throw new Error("The removed member could join again");
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes("4404")) throw error;
  }
  step("the removed member's reconnect is refused (4404)");
}

function step(text: string) {
  console.log(`- ${text}`);
}

async function main() {
  const email = `smoke-${Date.now()}@example.com`;
  await api("POST", "/auth/signup", { name: "WS smoke", email, password: "smoke-test-password" });
  step(`signed up ${email}`);
  const { canvas } = await api<{ canvas: { id: string } }>("POST", "/canvases", {
    title: "WS smoke test",
  });
  step(`created canvas ${canvas.id}`);
  const { ticket } = await api<{ ticket: string }>("POST", "/auth/ws-ticket");
  step("got a ws ticket");

  const ws = new WebSocket(`${WS}?ticket=${encodeURIComponent(ticket)}`, { origin: ORIGIN });
  const element = createElement({ type: "rectangle", x: 10, y: 10, width: 120, height: 80 });

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Timed out waiting for the WS server")),
      TIMEOUT_MS,
    );
    ws.on("open", () => {
      step("connected");
      ws.send(JSON.stringify({ type: "join_room", payload: { canvasId: canvas.id } }));
    });
    ws.on("message", (data) => {
      const parsed = serverMessageSchema.safeParse(JSON.parse(String(data)));
      if (!parsed.success) return reject(new Error("The server sent an invalid message"));
      const message: ServerMessage = parsed.data;
      if (message.type === "room_state") {
        step(
          `room_state: role ${message.payload.role}, ${message.payload.elements.length} elements`,
        );
        ws.send(JSON.stringify({ type: "elements_update", payload: { elements: [element] } }));
      } else if (message.type === "saved") {
        step(`saved at ${message.payload.at}, ack ${message.payload.ack}`);
        clearTimeout(timer);
        ws.close();
        resolve();
      } else if (message.type === "error") {
        reject(new Error(`Server error ${message.payload.code}: ${message.payload.message}`));
      }
    });
    ws.on("close", (code) => {
      if (code !== 1000 && code !== 1005) reject(new Error(`Closed with ${code}`));
    });
    ws.on("error", reject);
  });

  const { canvas: stored } = await api<{ canvas: { elements: { id: string }[] } }>(
    "GET",
    `/canvases/${canvas.id}`,
  );
  const found = stored.elements.some((e) => e.id === element.id);
  if (!found) throw new Error("The element is not in the database");
  step("the element is in the database");

  await membersCheck(canvas.id);

  if (!KEEP) {
    await api("DELETE", `/canvases/${canvas.id}`);
    step("deleted the canvas (pass --keep to keep it)");
  }
  console.log("Smoke test passed.");
}

main().catch((error: unknown) => {
  console.error(`Smoke test failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
