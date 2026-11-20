// UI screenshots for the UI track (docs/UI-PLAN.md U0.3). Development tooling, not part of
// the app, pnpm test or CI. Needs `pnpm dev` (web, HTTP and WS servers, database) and an
// installed Chrome (playwright-core never downloads browsers). Run from apps/web:
//
//   npx tsx scripts/ui-shots.ts [--pages home,signin,signup,draw,dashboard,canvas,settings,gallery]
//                               [--themes light,dark] [--fresh]
//                               [--web http://localhost:3000] [--api http://localhost:4000/api/v1]
//
// Writes ui-shots/<theme>/<width>/<page>.png (gitignored) at 1440x900, 768x1024, 844x390
// (a landscape phone: the desktop layout) and 390x844 (the phone layout), with the
// "theme" cookie set before loading. Under 768 px the draw and canvas pages also get
// <page>-sheet.png: a shape selected and the style sheet open (U6.6). Signed-in pages use one fixed dev account
// (ui-shots@example.test); its random password is kept in ui-shots/.account.json. --fresh
// uses a throwaway account instead. The account's canvas "UI shots" is reused and drawn only
// while empty. Refuses to run against anything but localhost / 127.0.0.1. Never prints
// passwords or cookies. Exit code 1 if any shot failed.
//
// "gallery" is the dev-only /dev/ui page (UI primitives, U2): gallery.png is the full page,
// gallery-tooltip.png and gallery-menu.png are viewport shots with a Tooltip and an open Menu
// (fixed-position popups are not reliable in full-page captures). Skipped when /dev/ui 404s.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import type { APIRequestContext, Browser, BrowserContext, Page } from "playwright-core";

type PageName =
  "home" | "signin" | "signup" | "draw" | "dashboard" | "canvas" | "settings" | "gallery";
type Theme = "light" | "dark";
type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;

const ALL_PAGES: PageName[] = [
  "home",
  "signin",
  "signup",
  "draw",
  "dashboard",
  "canvas",
  "settings",
  "gallery",
];
const ALL_THEMES: Theme[] = ["light", "dark"];
const SIZES = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
];
/** The editor's phone layout starts below this width (COMPACT_MAX_WIDTH + 1). */
const PHONE_LAYOUT_BELOW = 768;
const SIGNED_IN: ReadonlySet<PageName> = new Set(["dashboard", "canvas", "settings"]);
const FIXED_EMAIL = "ui-shots@example.test";
const CANVAS_TITLE = "UI shots";
const THUMBNAIL_WAIT_MS = 45_000;
/** Drawing happens at 1440x900 with the view panned right by this much (screen px), so the
 * scene region x 30..340 is clear of the style panel (left 16, 204 wide) while drawing. */
const DRAW_PAN_X = 600;

const OUT = fileURLToPath(new URL("../ui-shots/", import.meta.url));
const ACCOUNT_FILE = join(OUT, ".account.json");

// ---- Arguments -------------------------------------------------------------------------

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function listArg<T extends string>(name: string, all: readonly T[]): T[] {
  const value = arg(name);
  if (!value) return [...all];
  const items = value.split(",").map((item) => item.trim());
  const unknown = items.filter((item) => !all.includes(item as T));
  if (unknown.length > 0) {
    console.error(`Unknown --${name}: ${unknown.join(", ")} (allowed: ${all.join(", ")}).`);
    process.exit(1);
  }
  return items as T[];
}

function localUrl(name: string, fallback: string): string {
  const value = arg(name) ?? fallback;
  const host = new URL(value).hostname;
  if (host !== "localhost" && host !== "127.0.0.1") {
    console.error(
      `Refusing to run: --${name} must point to localhost or 127.0.0.1 (got "${host}").`,
    );
    process.exit(1);
  }
  return value.replace(/\/$/, "");
}

const WEB = localUrl("web", "http://localhost:3000");
const API = localUrl("api", "http://localhost:4000/api/v1");
const PAGES = listArg("pages", ALL_PAGES);
const THEMES = listArg("themes", ALL_THEMES);
const FRESH = process.argv.includes("--fresh");

const warnings: string[] = [];
const skips: string[] = [];
const failures: string[] = [];
const warn = (message: string) => {
  warnings.push(message);
  console.warn(`WARN ${message}`);
};

// ---- Account and canvas (HTTP API) -----------------------------------------------------

type Account = { email: string; password: string };

async function post(request: APIRequestContext, path: string, data: unknown) {
  return request.post(`${API}${path}`, { data, headers: { Origin: WEB } });
}

async function errorCode(response: Awaited<ReturnType<typeof post>>): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
  return `${response.status()} ${body?.error?.code ?? ""}`.trim();
}

async function signUp(request: APIRequestContext, email: string): Promise<Account | null> {
  const account = { email, password: randomBytes(18).toString("base64url") };
  const response = await post(request, "/auth/signup", { name: "UI Shots", ...account });
  if (response.ok()) return account;
  const code = await errorCode(response);
  if (code.includes("EMAIL_TAKEN")) return null;
  throw new Error(`Sign-up failed (${code}).`);
}

const throwawayEmail = () => `ui-shots-${Date.now()}@example.test`;

async function signUpThrowaway(request: APIRequestContext): Promise<Account> {
  const account = await signUp(request, throwawayEmail());
  if (!account) throw new Error("Sign-up failed: throwaway email already taken.");
  return account;
}

function saveAccount(account: Account) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(ACCOUNT_FILE, JSON.stringify(account, null, 2));
}

function readAccount(): Account | null {
  if (!existsSync(ACCOUNT_FILE)) return null;
  try {
    const value = JSON.parse(readFileSync(ACCOUNT_FILE, "utf8")) as Partial<Account>;
    return value.email && value.password ? { email: value.email, password: value.password } : null;
  } catch {
    return null;
  }
}

/** Signs the request context in (its cookies are the session). */
async function signIn(request: APIRequestContext): Promise<string> {
  if (FRESH) {
    const account = await signUpThrowaway(request);
    console.log(`Account: throwaway ${account.email} (--fresh)`);
    return account.email;
  }
  const saved = readAccount();
  if (saved) {
    const response = await post(request, "/auth/signin", saved);
    if (response.ok()) {
      console.log(`Account: ${saved.email} (saved)`);
      return saved.email;
    }
    if (response.status() !== 401)
      throw new Error(`Sign-in failed (${await errorCode(response)}).`);
    const account = await signUpThrowaway(request);
    saveAccount(account);
    console.log(`Account: saved one refused (401); new ${account.email} saved`);
    return account.email;
  }
  const account = (await signUp(request, FIXED_EMAIL)) ?? (await signUpThrowaway(request));
  saveAccount(account);
  console.log(`Account: ${account.email} (new, saved)`);
  return account.email;
}

type CanvasInfo = { id: string; hasThumbnail: boolean; liveElements: number };

async function findOrCreateCanvas(request: APIRequestContext): Promise<CanvasInfo> {
  const list = await request.get(`${API}/canvases`);
  if (!list.ok()) throw new Error(`GET /canvases failed (${await errorCode(list)}).`);
  const { canvases } = (await list.json()) as {
    canvases: { id: string; title: string; role: string }[];
  };
  let id = canvases.find((c) => c.title === CANVAS_TITLE && c.role === "OWNER")?.id;
  if (!id) {
    const created = await post(request, "/canvases", { title: CANVAS_TITLE });
    if (!created.ok()) throw new Error(`POST /canvases failed (${await errorCode(created)}).`);
    id = ((await created.json()) as { canvas: { id: string } }).canvas.id;
  }
  const detail = await request.get(`${API}/canvases/${id}`);
  if (!detail.ok()) throw new Error(`GET /canvases/:id failed (${await errorCode(detail)}).`);
  const { canvas } = (await detail.json()) as {
    canvas: { thumbnail: string | null; elements: { isDeleted?: boolean }[] };
  };
  return {
    id,
    hasThumbnail: canvas.thumbnail !== null,
    liveElements: canvas.elements.filter((element) => !element.isDeleted).length,
  };
}

// ---- Drawing in the real editor --------------------------------------------------------

async function sceneToScreen(page: Page) {
  const box = await page.locator(".konvajs-content").first().boundingBox();
  if (!box) throw new Error("Canvas not found.");
  return (x: number, y: number) => ({ x: box.x + x + DRAW_PAN_X, y: box.y + y });
}

/** Two labelled rectangles, a bound arrow and a text, all inside scene x 30..340, y 140..420. */
async function drawSample(page: Page) {
  await page.locator(".konvajs-content canvas").first().waitFor();
  await page.mouse.move(720, 600);
  await page.mouse.wheel(-DRAW_PAN_X, 0);
  await page.waitForTimeout(300);
  const at = await sceneToScreen(page);

  const drag = async (key: string, from: [number, number], to: [number, number]) => {
    await page.keyboard.press(key);
    const a = at(...from);
    const b = at(...to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  };
  const label = async (point: [number, number], text: string) => {
    const p = at(...point);
    await page.mouse.dblclick(p.x, p.y);
    await page.locator("textarea[data-text-editor]").waitFor();
    await page.keyboard.type(text);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  };

  await drag("r", [40, 150], [170, 230]);
  await label([105, 190], "Start");
  await drag("r", [200, 320], [330, 400]);
  await label([265, 360], "Finish");
  await drag("a", [105, 230], [265, 320]);
  await page.keyboard.press("t");
  const textAt = at(40, 300);
  await page.mouse.click(textAt.x, textAt.y);
  await page.locator("textarea[data-text-editor]").waitFor();
  await page.keyboard.type("UI shots");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape"); // clear the selection
}

async function prepareCanvas(browser: Browser, auth: StorageState, info: CanvasInfo) {
  if (info.liveElements > 0) {
    if (!info.hasThumbnail) warn("canvas has elements but no thumbnail; dashboard card is empty");
    return;
  }
  const context = await browser.newContext({ storageState: auth, viewport: SIZES[0] });
  try {
    const page = await context.newPage();
    await page.goto(`${WEB}/canvas/${info.id}`, { timeout: 60_000 });
    await page.getByText("All changes saved").waitFor({ timeout: 30_000 });
    await drawSample(page);
    await page.getByText("All changes saved").waitFor({ timeout: 15_000 });
    console.log("Canvas drawn; waiting for its thumbnail upload...");
    try {
      await page.waitForResponse(
        (r) => r.url().endsWith(`/canvases/${info.id}/thumbnail`) && r.request().method() === "PUT",
        { timeout: THUMBNAIL_WAIT_MS },
      );
    } catch {
      warn("no thumbnail upload within 45 s; dashboard card may be empty");
    }
  } finally {
    await context.close();
  }
}

async function prepareGuest(browser: Browser): Promise<StorageState> {
  const context = await browser.newContext({ viewport: SIZES[0] });
  try {
    const page = await context.newPage();
    await page.goto(`${WEB}/draw`, { timeout: 60_000 });
    await drawSample(page);
    await page.waitForTimeout(1000); // LocalAdapter autosave is debounced by 500 ms
    return await context.storageState();
  } finally {
    await context.close();
  }
}

// ---- Shots -----------------------------------------------------------------------------

const HIDE_DEV_UI = "nextjs-portal { display: none !important; }";

/** True when the scene layer (first Konva canvas) has any drawn pixel. */
async function sceneHasPixels(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(".konvajs-content canvas");
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || canvas.width === 0 || canvas.height === 0) return false;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 3; i < data.length; i += 16) if (data[i]! > 0) return true;
    return false;
  });
}

async function waitReady(page: Page, name: PageName, shot: string) {
  if (name === "draw" || name === "canvas") {
    if (name === "canvas") await page.getByText("All changes saved").waitFor({ timeout: 30_000 });
    await page.locator(".konvajs-content canvas").first().waitFor({ timeout: 30_000 });
    let drawn = false;
    for (let tries = 0; tries < 20 && !drawn; tries += 1) {
      drawn = await sceneHasPixels(page);
      if (!drawn) await page.waitForTimeout(250);
    }
    if (!drawn) warn(`${shot}: canvas looks empty`);
  }
  if (name === "dashboard") {
    await page.getByText(CANVAS_TITLE).first().waitFor({ timeout: 30_000 });
    const thumbnail = page.locator('img[src^="data:image"]').first();
    const shown = await thumbnail
      .waitFor({ timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    if (!shown) warn(`${shot}: no thumbnail on the card`);
    else await thumbnail.evaluate((img: HTMLImageElement) => img.decode().catch(() => undefined));
  }
  if (name === "gallery") {
    // Hydrated: the ThemeToggle drops its aria-hidden placeholder, and handlers are attached.
    await page
      .locator('[role="radiogroup"][aria-label="Theme"]:not([aria-hidden])')
      .waitFor({ timeout: 30_000 });
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForTimeout(300);
}

function pathFor(name: PageName, canvasId: string | undefined): string {
  if (name === "home") return "/";
  if (name === "canvas") return `/canvas/${canvasId}`;
  if (name === "gallery") return "/dev/ui";
  return `/${name}`;
}

/**
 * Two viewport shots of the gallery's popups (a Menu closes on scroll, so each gets its own):
 * gallery-tooltip.png (a Tooltip with its shortcut) and gallery-menu.png (a Menu opened by
 * keyboard, first item focused, with disabled items, a link, separators and a danger item).
 */
async function shootGalleryOpen(page: Page, theme: Theme, size: (typeof SIZES)[number]) {
  const dir = join(OUT, theme, String(size.width));
  const options = { animations: "disabled", caret: "hide" } as const;

  const tooltipTrigger = page.locator('[data-gallery="tooltip"] button');
  await tooltipTrigger.scrollIntoViewIfNeeded();
  await tooltipTrigger.hover();
  // That tooltip only repeats the button's name, so it is aria-hidden: find it by CSS.
  await page
    .locator('[role="tooltip"]:not([hidden])', { hasText: "Rectangle" })
    .waitFor({ timeout: 5000 });
  await page.screenshot({ path: join(dir, "gallery-tooltip.png"), ...options });
  await page.mouse.move(0, 0);

  const menuTrigger = page.locator('[data-gallery="menu"] button');
  await menuTrigger.scrollIntoViewIfNeeded();
  await menuTrigger.focus();
  await page.keyboard.press("ArrowDown");
  await page.getByRole("menu").waitFor({ timeout: 5000 });
  await page.screenshot({ path: join(dir, "gallery-menu.png"), ...options });
  console.log(`ok   ${theme}/${size.width}/gallery-tooltip, gallery-menu`);
}

/**
 * Phone layout only: selects the first rectangle (the scene starts at the origin, the sample
 * is at scene x 40..170, y 150..230) and opens the style sheet: <page>-sheet.png.
 */
async function shootSheet(page: Page, theme: Theme, size: (typeof SIZES)[number], name: string) {
  await page.mouse.click(105, 190);
  await page.getByRole("button", { name: "Show style panel" }).click();
  await page.getByRole("complementary", { name: "Style" }).waitFor({ timeout: 5000 });
  const file = join(OUT, theme, String(size.width), `${name}-sheet.png`);
  await page.screenshot({ path: file, animations: "disabled", caret: "hide" });
  console.log(`ok   ${theme}/${size.width}/${name}-sheet`);
}

async function shoot(
  browser: Browser,
  name: PageName,
  theme: Theme,
  size: (typeof SIZES)[number],
  state: StorageState | undefined,
  canvasId: string | undefined,
): Promise<boolean> {
  const shot = `${theme}/${size.width}/${name}`;
  const context = await browser.newContext({
    viewport: size,
    colorScheme: theme,
    ...(state ? { storageState: state } : {}),
  });
  try {
    await context.addCookies([{ name: "theme", value: theme, url: WEB }]);
    const page = await context.newPage();
    const response = await page.goto(`${WEB}${pathFor(name, canvasId)}`, { timeout: 60_000 });
    if ((name === "settings" || name === "gallery") && response?.status() === 404) {
      skips.push(shot);
      console.log(`skip ${shot} (404)`);
      return false;
    }
    await page.addStyleTag({ content: HIDE_DEV_UI });
    await waitReady(page, name, shot);
    const file = join(OUT, theme, String(size.width), `${name}.png`);
    mkdirSync(join(OUT, theme, String(size.width)), { recursive: true });
    await page.screenshot({ path: file, fullPage: true, animations: "disabled", caret: "hide" });
    console.log(`ok   ${shot}`);
    if (name === "gallery") await shootGalleryOpen(page, theme, size);
    if ((name === "draw" || name === "canvas") && size.width < PHONE_LAYOUT_BELOW) {
      await shootSheet(page, theme, size, name);
    }
    return true;
  } catch (error) {
    failures.push(shot);
    console.error(`FAIL ${shot}: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
    return false;
  } finally {
    await context.close();
  }
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  let written = 0;
  try {
    let auth: StorageState | undefined;
    let guest: StorageState | undefined;
    let canvasId: string | undefined;

    if (PAGES.some((name) => SIGNED_IN.has(name))) {
      const context = await browser.newContext();
      try {
        await signIn(context.request);
        const info = await findOrCreateCanvas(context.request);
        canvasId = info.id;
        auth = await context.storageState();
        await prepareCanvas(browser, auth, info);
      } finally {
        await context.close();
      }
    }
    if (PAGES.includes("draw")) guest = await prepareGuest(browser);

    for (const theme of THEMES) {
      for (const size of SIZES) {
        for (const name of PAGES) {
          const state = SIGNED_IN.has(name) ? auth : name === "draw" ? guest : undefined;
          if (await shoot(browser, name, theme, size, state, canvasId)) written += 1;
        }
      }
    }
  } finally {
    await browser.close();
  }
  console.log(
    `\n${written} PNGs written to ${OUT}` +
      `\nskipped: ${skips.length ? skips.join(", ") : "none"}` +
      `\nwarnings: ${warnings.length ? warnings.join("; ") : "none"}` +
      `\nfailed: ${failures.length ? failures.join(", ") : "none"}`,
  );
  if (failures.length > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
