// Frame rate on the dense 1,000-element scene with 20 simulated remote cursors at 20
// updates per second each, against a baseline without them (task 4.2). Also reports scene
// layer redraws during the cursor run (should be 0). Development only; needs `pnpm dev`
// (the DevTools are dev-only, shown with ?devtools) and Chrome.
// Run from apps/web: npx tsx scripts/measure-cursors.ts [http://localhost:3000] [--headed]
import { chromium } from "playwright-core";

const WEB = process.argv.find((arg) => arg.startsWith("http")) ?? "http://localhost:3000";
const HEADED = process.argv.includes("--headed");

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: !HEADED });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${WEB}/draw?devtools`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "Clear scene" }).click();
    await page.getByRole("button", { name: "Insert 1,000 (dense)" }).click();
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Cursors x20" }).click();
    const handle = await page.waitForFunction(
      () => {
        const value = document
          .querySelector("[data-cursor-report]")
          ?.getAttribute("data-cursor-report");
        return value && value !== "running" ? value : null;
      },
      undefined,
      { timeout: 60_000 },
    );
    console.log(JSON.parse(String(await handle.jsonValue())));
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
