// Times the dashboard thumbnail on the dense 1,000-element scene and checks that 20 in a row
// leave no Konva stages, canvases or DOM nodes behind (task 3.7). Development only; needs
// `pnpm dev` (the DevTools are dev-only, shown with ?devtools) and Chrome.
// Run from apps/web: npx tsx scripts/measure-thumbnail.ts [http://localhost:3000]
import { chromium } from "playwright-core";

const WEB = process.argv[2] ?? "http://localhost:3000";

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`${WEB}/draw?devtools`);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole("button", { name: "Clear scene" }).click();
    await page.getByRole("button", { name: "Insert 1,000 (dense)" }).click();
    const button = page.getByRole("button", { name: "Thumbnail x20" });
    await button.click();
    const handle = await page.waitForFunction(
      () => {
        const value = document
          .querySelector("[data-thumbnail-report]")
          ?.getAttribute("data-thumbnail-report");
        return value && value !== "running" ? value : null;
      },
      undefined,
      { timeout: 120_000 },
    );
    const report = JSON.parse(String(await handle.jsonValue())) as Record<string, number>;
    console.log(report);
    const leaked =
      report["stagesAfter"] !== report["stagesBefore"] ||
      report["canvasesAfter"] !== report["canvasesBefore"] ||
      report["nodesAfter"] !== report["nodesBefore"];
    console.log(leaked ? "LEAK: something was left behind" : "No leaks after 20 thumbnails.");
    if (leaked) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
