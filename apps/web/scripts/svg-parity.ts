// PNG vs SVG parity check (task 2.3). Development tooling, not part of the app, pnpm test or
// CI. Needs the dev server (pnpm dev) and an installed Chrome (playwright-core never
// downloads browsers). Run from apps/web:
//   npx tsx scripts/svg-parity.ts [url]        (default http://localhost:3000/draw)
// It loads a fixture with every element type, exports it through the app as PNG (2x) and
// SVG, rasterizes the SVG in the same browser at the PNG's size, and reports the share of
// differing pixels plus the largest connected differing region. Images are saved to a
// temp folder (printed at the end).
import { createElement } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { chromium } from "playwright-core";
import type { Page } from "playwright-core";

const APP_URL = process.argv[2] ?? "http://localhost:3000/draw";
const SCALE = 2;
/** A channel difference above this counts as a differing pixel (anti-aliasing is below). */
const THRESHOLD = 40;
/** Pass limits, fixed before the U6.3 run: share of differing pixels, largest region (2x). */
const MAX_DIFFERING_PERCENT = 0.05;
const MAX_REGION_PX = 40;

const el = (input: Record<string, unknown>) => createElement(input as never) as CanvasElement;
let z = 0;
const next = () => ++z;

/** CRC-32 of a PNG chunk (type + data). */
function crc32(bytes: Buffer): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

/** A smooth RGBA gradient PNG with some transparency, as a data URI (the image fixture). */
function gradientPng(width: number, height: number): string {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    for (let x = 0; x < width; x++) {
      const at = row + 1 + x * 4;
      rows.set([(255 * x) / width, (255 * y) / height, 160, x < width / 4 ? 128 : 255], at);
    }
  }
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString("base64")}`;
}

/**
 * Every element type and the tricky cases: rotation, wrapping, overflow, Unicode, negatives,
 * and an image (stretched, rotated, translucent).
 */
function fixture(): CanvasElement[] {
  const rotated = el({
    type: "rectangle",
    id: "rotated",
    x: 520,
    y: 40,
    width: 160,
    height: 90,
    angle: 0.6,
    fillColor: "#d0bfff",
    text: "Rotated text in a rotated shape",
    zIndex: next(),
  });
  const wave = Array.from(
    { length: 24 },
    (_, i) => [i * 10, Math.sin(i / 2.5) * 25 + 25] as [number, number],
  );
  return [
    el({
      type: "rectangle",
      id: "neg",
      x: -260,
      y: -180,
      width: 140,
      height: 70,
      fillColor: "#ffec99",
      text: "Negative coords",
      zIndex: next(),
    }),
    el({
      type: "rectangle",
      id: "rounded",
      x: 20,
      y: 20,
      width: 180,
      height: 90,
      roundness: 18,
      fillColor: "#ffc9c9",
      strokeWidth: 3,
      text: "Rounded box with text that wraps onto lines",
      zIndex: next(),
    }),
    el({
      type: "ellipse",
      id: "ellipse",
      x: 240,
      y: 20,
      width: 200,
      height: 110,
      angle: -0.35,
      fillColor: "#a5d8ff",
      text: "Rotated ellipse",
      textAlign: "left",
      zIndex: next(),
    }),
    el({
      type: "diamond",
      id: "diamond",
      x: 20,
      y: 160,
      width: 180,
      height: 120,
      strokeStyle: "dashed",
      fillColor: "#b2f2bb",
      opacity: 50,
      text: "Dashed, 50%",
      zIndex: next(),
    }),
    el({
      type: "rectangle",
      id: "overflow",
      x: 240,
      y: 190,
      width: 90,
      height: 30,
      text: "Text much taller than its small shape overflows above and below",
      fontSize: 14,
      zIndex: next(),
    }),
    rotated,
    el({
      type: "line",
      id: "line",
      x: 380,
      y: 170,
      width: 120,
      height: 80,
      strokeStyle: "dotted",
      strokeWidth: 3,
      points: [
        [0, 0],
        [60, 80],
        [120, 10],
      ],
      zIndex: next(),
    }),
    el({
      type: "arrow",
      id: "arrow",
      x: 380,
      y: 300,
      width: 220,
      height: 0,
      points: [
        [0, 0],
        [220, -150],
      ],
      startArrowhead: "triangle",
      endArrowhead: "arrow",
      endBinding: { elementId: "rotated", anchor: [0, 0.5] },
      text: "bound label",
      zIndex: next(),
    }),
    el({
      type: "arrow",
      id: "thick",
      x: 40,
      y: 330,
      width: 200,
      height: 40,
      strokeWidth: 4,
      points: [
        [0, 0],
        [100, 40],
        [200, 0],
      ],
      endArrowhead: "triangle",
      strokeStyle: "dashed",
      zIndex: next(),
    }),
    el({
      type: "freedraw",
      id: "free",
      x: 40,
      y: 400,
      width: 230,
      height: 50,
      strokeWidth: 3,
      points: wave,
      zIndex: next(),
    }),
    el({
      type: "text",
      id: "left",
      x: 320,
      y: 380,
      width: 0,
      height: 75,
      text: "Left aligned\nsecond line\n3",
      zIndex: next(),
    }),
    el({
      type: "text",
      id: "center",
      x: 480,
      y: 380,
      width: 180,
      height: 50,
      text: "Centered\nmulti-line text",
      textAlign: "center",
      fontFamily: "Georgia, 'Times New Roman', serif",
      zIndex: next(),
    }),
    el({
      type: "text",
      id: "right",
      x: 480,
      y: 450,
      width: 180,
      height: 50,
      text: "Right aligned\nmono",
      textAlign: "right",
      fontFamily: "ui-monospace, 'Cascadia Code', Menlo, monospace",
      zIndex: next(),
    }),
    el({
      type: "text",
      id: "unicode",
      x: 40,
      y: 480,
      width: 0,
      height: 30,
      text: "Grüße · 漢字 · Ωμέγα · 😀 ✓ ★",
      fontSize: 22,
      strokeColor: "#1971c2",
      zIndex: next(),
    }),
    // Stretched (not its 64 x 32 ratio), rotated and at 70% opacity, with a transparent band.
    el({
      type: "image",
      id: "image",
      x: 420,
      y: 440,
      width: 160,
      height: 100,
      angle: -0.3,
      opacity: 70,
      strokeWidth: 0,
      src: gradientPng(64, 32),
      zIndex: next(),
    }),
    ...cornersAndHeads(),
  ];
}

/** "Pill": the corner radius the style panel stores (clamped to half the shorter side). */
const PILL = 10_000_000;
const HEADS = [null, "arrow", "triangle"] as const;

/** Task U6.3: Sharp, Rounded and Pill corners (wide, tall, rotated) and all 9 head pairs. */
function cornersAndHeads(): CanvasElement[] {
  const corners = [
    { id: "sharp", x: 20, y: 600, width: 150, height: 80, roundness: null },
    { id: "rounded12", x: 200, y: 600, width: 150, height: 80, roundness: 12 },
    { id: "pill-wide", x: 380, y: 610, width: 240, height: 60, roundness: PILL },
    { id: "pill-tall", x: 650, y: 570, width: 56, height: 170, roundness: PILL },
    { id: "pill-rotated", x: 740, y: 620, width: 200, height: 70, roundness: PILL, angle: 0.5 },
  ].map(({ id, ...box }, i) =>
    el({
      type: "rectangle",
      id,
      ...box,
      fillColor: i % 2 ? "#a5d8ff" : "transparent",
      strokeWidth: i === 2 ? 4 : 2,
      zIndex: next(),
    }),
  );
  const heads = HEADS.flatMap((start, row) =>
    HEADS.map((end, col) =>
      el({
        type: "arrow",
        id: `heads-${start ?? "none"}-${end ?? "none"}`,
        x: 40 + col * 240,
        y: 800 + row * 70,
        width: 170,
        height: 30,
        strokeWidth: row === 2 ? 3 : 2,
        points: [
          [0, 30],
          [170, 0],
        ],
        startArrowhead: start,
        endArrowhead: end,
        zIndex: next(),
      }),
    ),
  );
  return [...corners, ...heads];
}

async function exportFile(page: Page, format: "PNG" | "SVG"): Promise<Buffer> {
  await page.getByRole("button", { name: "Main menu" }).click();
  await page.getByRole("menuitem", { name: /Export image/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(format, { exact: true }).check();
  if (format === "PNG") await dialog.getByLabel(`${SCALE}×`, { exact: true }).check();
  await dialog.getByLabel("Background").setChecked(true);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: `Export ${format}` }).click(),
  ]);
  const path = await download.path();
  // The dialog stays open after an export (task 2.4, "Saved ..."): close it.
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  return readFileSync(path);
}

interface Comparison {
  width: number;
  height: number;
  differing: number;
  largestRegion: number;
  svgRaster: string;
  diff: string;
}

/** Runs in the page: rasterize the SVG at the PNG's size, diff, find connected regions. */
async function compare(
  page: Page,
  png: Buffer,
  svg: string,
  threshold: number,
): Promise<Comparison> {
  return page.evaluate(
    async ({ pngB64, svgText, threshold }) => {
      const load = (src: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("image failed to load"));
          img.src = src;
        });
      const pngImg = await load(`data:image/png;base64,${pngB64}`);
      const svgUrl = URL.createObjectURL(new Blob([svgText], { type: "image/svg+xml" }));
      const svgImg = await load(svgUrl);
      const { width, height } = pngImg;
      const pixels = (img: HTMLImageElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
        ctx.drawImage(img, 0, 0, width, height);
        return { canvas, data: ctx.getImageData(0, 0, width, height).data };
      };
      const a = pixels(pngImg);
      const b = pixels(svgImg);
      URL.revokeObjectURL(svgUrl);
      const mask = new Uint8Array(width * height);
      let differing = 0;
      for (let i = 0; i < mask.length; i++) {
        const o = i * 4;
        let max = 0;
        for (let c = 0; c < 4; c++)
          max = Math.max(max, Math.abs((a.data[o + c] ?? 0) - (b.data[o + c] ?? 0)));
        if (max > threshold) {
          mask[i] = 1;
          differing++;
        }
      }
      // Largest 8-connected region of differing pixels.
      const seen = new Uint8Array(mask.length);
      let largestRegion = 0;
      const stack: number[] = [];
      for (let start = 0; start < mask.length; start++) {
        if (!mask[start] || seen[start]) continue;
        let size = 0;
        stack.push(start);
        seen[start] = 1;
        while (stack.length) {
          const i = stack.pop() as number;
          size++;
          const x = i % width;
          const y = (i - x) / width;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
              const j = ny * width + nx;
              if (mask[j] && !seen[j]) {
                seen[j] = 1;
                stack.push(j);
              }
            }
        }
        largestRegion = Math.max(largestRegion, size);
      }
      // Diff image: the PNG faded, differing pixels in red.
      const out = document.createElement("canvas");
      out.width = width;
      out.height = height;
      const ctx = out.getContext("2d") as CanvasRenderingContext2D;
      ctx.globalAlpha = 0.25;
      ctx.drawImage(pngImg, 0, 0);
      ctx.globalAlpha = 1;
      const diff = ctx.getImageData(0, 0, width, height);
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        diff.data.set([230, 0, 0, 255], i * 4);
      }
      ctx.putImageData(diff, 0, 0);
      return {
        width,
        height,
        differing,
        largestRegion,
        svgRaster: b.canvas.toDataURL("image/png"),
        diff: out.toDataURL("image/png"),
      };
    },
    { pngB64: png.toString("base64"), svgText: svg, threshold },
  );
}

async function main() {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width: 1280, height: 800 },
  });
  // tsx (esbuild) wraps named functions in a __name() helper that the page does not have.
  await context.addInitScript({ content: "window.__name = (fn) => fn;" });
  const page = await context.newPage();
  try {
    await run(page);
  } finally {
    await browser.close();
  }
}

async function run(page: Page) {
  await page.goto(APP_URL);
  await page.waitForSelector("canvas");
  await page.getByRole("button", { name: "Main menu" }).waitFor();

  const outDir = join(tmpdir(), `excalclone-parity-${Date.now()}`);
  mkdirSync(outDir, { recursive: true });
  const scene = join(outDir, "fixture.json");
  writeFileSync(scene, JSON.stringify({ type: "excalclone", version: 1, elements: fixture() }));
  await page.getByRole("button", { name: "Main menu" }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("menuitem", { name: /Open file/ }).click(),
  ]);
  await chooser.setFiles(scene);
  await page.getByRole("button", { name: /Replace canvas/ }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });

  const png = await exportFile(page, "PNG");
  const svg = (await exportFile(page, "SVG")).toString("utf8");
  const result = await compare(page, png, svg, THRESHOLD);

  const dataUrl = (url: string) => Buffer.from(url.split(",")[1] ?? "", "base64");
  writeFileSync(join(outDir, "export.png"), png);
  writeFileSync(join(outDir, "export.svg"), svg);
  writeFileSync(join(outDir, "svg-raster.png"), dataUrl(result.svgRaster));
  writeFileSync(join(outDir, "diff.png"), dataUrl(result.diff));

  const total = result.width * result.height;
  const percent = (100 * result.differing) / total;
  console.log(`size            ${result.width} x ${result.height} px (PNG ${SCALE}x)`);
  console.log(
    `differing       ${result.differing} px = ${percent.toFixed(3)}% (channel delta > ${THRESHOLD})`,
  );
  console.log(`largest region  ${result.largestRegion} px (8-connected)`);
  const pass = percent < MAX_DIFFERING_PERCENT && result.largestRegion < MAX_REGION_PX;
  console.log(
    `result          ${pass ? "PASS" : "FAIL"} (limits: < ${MAX_DIFFERING_PERCENT}%, region < ${MAX_REGION_PX} px)`,
  );
  console.log(`images          ${outDir}`);
  if (!pass) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
