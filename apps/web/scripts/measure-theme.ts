// Canvas dark mode cost (task U1.2): fps for pan and drag on the dense 1,000-element scene in
// light and dark, at normal speed and with 4x CPU throttling, plus the time to switch theme
// (click until the scene is drawn again). Development only; not part of pnpm test or CI.
//
// Needs the PRODUCTION build (LLD 8.8) and the installed Chrome (no browser download):
//   pnpm --filter web build && pnpm --filter web exec next start --port 3100
//   (from apps/web) npx tsx scripts/measure-theme.ts [http://localhost:3100] [--headed] [--no-switch]
// The DevTools are dev-only, so the seeded stress scene goes into the guest scene in
// localStorage (the LocalAdapter format) before /draw loads.
import { fakeMeasure } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { chromium } from "playwright-core";
import type { Page } from "playwright-core";
import { generateStressScene } from "../features/editor/lib/stress-scene";
import { GUEST_SCENE_KEY } from "../features/editor/sync/local-adapter";

const WEB = process.argv.find((arg) => arg.startsWith("http")) ?? "http://localhost:3100";
const HEADED = process.argv.includes("--headed");
/** Skip the theme switch (e.g. to measure a baseline build that has no theme toggle). */
const NO_SWITCH = process.argv.includes("--no-switch");
const VIEW = { width: 1280, height: 800 };
const THEMES = ["light", "dark"] as const;
const CPU_RATES = [1, 4] as const;
const GESTURE_STEPS = 120;
const SWITCHES = 6;

interface FrameStats {
  fps: number;
  worstFrameMs: number;
}

/** A filled, unrotated rectangle in the middle of the view, on top of its neighbours. */
function dragTarget(scene: readonly CanvasElement[]): { x: number; y: number } {
  const candidates = scene.filter(
    (element) =>
      element.type === "rectangle" &&
      element.fillColor !== "transparent" &&
      element.angle === 0 &&
      element.x > 300 &&
      element.x + element.width < VIEW.width - 300 &&
      element.y > 200 &&
      element.y + element.height < VIEW.height - 200,
  );
  const top = candidates.sort((a, b) => b.zIndex - a.zIndex)[0];
  if (!top) throw new Error("No drag target in view");
  return { x: top.x + top.width / 2, y: top.y + top.height / 2 };
}

/** Frame rate while `gesture` runs, from requestAnimationFrame timestamps in the page. */
async function framesDuring(page: Page, gesture: () => Promise<void>): Promise<FrameStats> {
  await page.evaluate(() => {
    const state = { times: [] as number[], running: true };
    (window as unknown as { __frames: typeof state }).__frames = state;
    const tick = (time: number) => {
      state.times.push(time);
      if (state.running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await gesture();
  const times = await page.evaluate(() => {
    const state = (window as unknown as { __frames: { times: number[]; running: boolean } })
      .__frames;
    state.running = false;
    return state.times;
  });
  const gaps = times.slice(1).map((time, i) => time - times[i]!);
  const span = times[times.length - 1]! - times[0]!;
  return {
    fps: Math.round(((times.length - 1) / span) * 1000 * 10) / 10,
    worstFrameMs: Math.round(Math.max(...gaps)),
  };
}

async function pan(page: Page): Promise<void> {
  const start = { x: VIEW.width / 2, y: VIEW.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: "middle" });
  for (let i = 1; i <= GESTURE_STEPS; i++) {
    const t = (i / GESTURE_STEPS) * Math.PI * 2;
    await page.mouse.move(start.x + Math.sin(t) * 250, start.y + Math.sin(t * 2) * 120);
  }
  await page.mouse.up({ button: "middle" });
}

async function drag(page: Page, target: { x: number; y: number }): Promise<void> {
  await page.mouse.move(target.x, target.y);
  await page.mouse.down();
  for (let i = 1; i <= GESTURE_STEPS; i++) {
    const t = (i / GESTURE_STEPS) * Math.PI * 2;
    await page.mouse.move(target.x + Math.sin(t) * 200, target.y + Math.sin(t * 2) * 100);
  }
  await page.mouse.move(target.x, target.y);
  await page.mouse.up();
  // Put the moved element back exactly (undo), so every run starts from the same scene.
  await page.keyboard.press("Control+z");
}

/** Click a theme option in the (temporary) main menu toggle until the next drawn frame. */
async function switchTimes(page: Page, from: (typeof THEMES)[number]): Promise<number[]> {
  await page.getByRole("button", { name: "Main menu" }).click();
  const times: number[] = [];
  let theme: string = from;
  for (let i = 0; i < SWITCHES; i++) {
    theme = theme === "light" ? "Dark" : "Light";
    const label = theme;
    times.push(
      await page.evaluate(async (name) => {
        const option = [...document.querySelectorAll("label")].find((l) =>
          l.textContent?.trim().endsWith(name),
        );
        if (!option) throw new Error(`No ${name} option`);
        const start = performance.now();
        option.click();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return Math.round(performance.now() - start);
      }, label),
    );
    theme = label.toLowerCase();
    await page.waitForTimeout(300);
  }
  await page.keyboard.press("Escape");
  return times;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

async function main() {
  const scene = generateStressScene({
    layout: "dense",
    origin: { x: 0, y: 0 },
    measure: fakeMeasure,
  });
  const stored = JSON.stringify({ version: 1, elements: scene });
  const target = dragTarget(scene);
  const browser = await chromium.launch({ channel: "chrome", headless: !HEADED });
  const rows: string[] = [];
  try {
    for (const rate of CPU_RATES) {
      for (const theme of THEMES) {
        const context = await browser.newContext({ viewport: VIEW });
        await context.addCookies([{ name: "theme", value: theme, url: WEB }]);
        // tsx (esbuild keepNames) wraps named functions passed to page.evaluate in __name().
        await context.addInitScript("globalThis.__name = (fn) => fn;");
        await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [
          GUEST_SCENE_KEY,
          stored,
        ] as const);
        const page = await context.newPage();
        await page.goto(`${WEB}/draw`);
        await page.locator('[aria-label="Drawing canvas"] canvas').first().waitFor();
        await page.waitForTimeout(1500);
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate });

        const panStats = await framesDuring(page, () => pan(page));
        const dragStats = await framesDuring(page, () => drag(page, target));
        const switches = NO_SWITCH ? [0] : await switchTimes(page, theme);
        rows.push(
          `${rate}x CPU ${theme.padEnd(5)} | pan ${panStats.fps} fps (worst ${panStats.worstFrameMs} ms)` +
            ` | drag ${dragStats.fps} fps (worst ${dragStats.worstFrameMs} ms)` +
            ` | switch median ${median(switches)} ms [${switches.join(", ")}]`,
        );
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`Dense scene: ${scene.length} elements, view ${VIEW.width}x${VIEW.height}`);
  for (const row of rows) console.log(row);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
