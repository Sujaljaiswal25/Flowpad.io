import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Motion rule (UI-PLAN 4.2, U8): with prefers-reduced-motion every animation is off.
// globals.css shortens every animation and transition to 0.01 ms; on top of that each CSS
// file that defines @keyframes must switch its animations off itself, so nothing depends on
// the global rule alone and nothing is left half-way (fill modes).

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const SCANNED = ["app", "features", "shared"];

function cssFiles(dir: string): string[] {
  return readdirSync(join(webRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : cssFiles(path);
    return entry.name.endsWith(".css") ? [path] : [];
  });
}

const read = (path: string) =>
  readFileSync(join(webRoot, path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The bodies of every @media (prefers-reduced-motion: reduce) block. */
function reducedBlocks(css: string): string[] {
  const blocks: string[] = [];
  const pattern = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/g;
  for (let match = pattern.exec(css); match; match = pattern.exec(css)) {
    let depth = 1;
    let i = match.index + match[0].length;
    const start = i;
    while (depth > 0 && i < css.length) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") depth--;
      i++;
    }
    blocks.push(css.slice(start, i - 1));
  }
  return blocks;
}

const files = SCANNED.flatMap(cssFiles);

describe("reduced motion", () => {
  it("globals.css shortens every animation and transition", () => {
    const global = reducedBlocks(read("app/globals.css")).join("\n");
    expect(global).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(global).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
  });

  it.each(files.filter((f) => /@keyframes/.test(read(f))))(
    "%s switches its own animations off",
    (file) => {
      const blocks = reducedBlocks(read(file)).join("\n");
      expect(
        blocks,
        `${file} needs @media (prefers-reduced-motion: reduce) { ... animation: none }`,
      ).toMatch(/animation:\s*none/);
    },
  );

  it("finds the U8 animations (the scan is not empty)", () => {
    const animated = files.filter((f) => /@keyframes/.test(read(f)));
    for (const file of [
      "shared/ui/Menu.module.css",
      "shared/ui/Popover.module.css",
      "shared/ui/Tooltip.module.css",
      "shared/ui/Modal.module.css",
      "shared/ui/ToastViewport.module.css",
    ]) {
      expect(animated).toContain(file);
    }
  });

  it("button presses scale only through a transition (off with reduced motion)", () => {
    for (const file of ["shared/ui/Button.module.css", "shared/ui/IconButton.module.css"]) {
      const css = read(file);
      expect(css).toMatch(/:active[^{]*\{[^}]*transform:\s*scale/);
      expect(reducedBlocks(css).join("\n")).toMatch(/transform:\s*none/);
    }
  });
});
