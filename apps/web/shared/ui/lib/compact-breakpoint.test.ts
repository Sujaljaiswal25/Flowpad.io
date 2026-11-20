import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { COMPACT_MAX_WIDTH } from "./media-query";

// CSS cannot import COMPACT_MAX_WIDTH, so the editor's CSS modules repeat it. Every file that
// takes part in the phone layout (U6.6) must use the same number, or the CSS and the
// useCompactLayout() hook would switch at different widths.

const FILES = [
  "features/editor/components/Toolbar.module.css",
  "features/editor/components/ZoomControls.module.css",
  "features/editor/components/HelpButton.module.css",
  "features/editor/components/StylePanel.module.css",
  "features/export/components/MainMenu.module.css",
  "features/collaboration/components/CanvasHeader.module.css",
  "features/workspace/GuestHeader.module.css",
  "features/workspace/Editor.module.css",
  "features/ai/components/AiPanel.module.css",
  "features/ai/components/AiSignInHint.module.css",
];

const read = (file: string) =>
  readFileSync(fileURLToPath(new URL(`../../../${file}`, import.meta.url)), "utf-8");

describe("phone layout breakpoint in CSS", () => {
  it.each(FILES)("%s uses max-width %spx", (file) => {
    const widths = [...read(file).matchAll(/@media\s*\(max-width:\s*(\d+)px\)/g)].map((match) =>
      Number(match[1]),
    );
    expect(widths.length).toBeGreaterThan(0);
    for (const width of widths) expect(width).toBe(COMPACT_MAX_WIDTH);
  });
});
