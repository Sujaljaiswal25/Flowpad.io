import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createElement,
  elementsToSvg,
  fakeFontMetrics,
  fakeMeasure,
  fakeWrapText,
} from "@repo/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EXPORT_BACKGROUND } from "@/shared/theme";
import { sceneSvg } from "./svg";

// Rule U3: exports are always light. The app's theme lives in the DOM (data-theme, the
// "theme" cookie) and in React context; the export path reads none of them, so the SVG text
// is byte-identical whatever the user sees. Konva cannot measure in Node: fake measurement.
vi.mock("@/features/editor", async () => {
  const common = await import("@repo/common");
  return {
    measureText: common.fakeMeasure,
    wrapText: common.fakeWrapText,
    fontMetrics: common.fakeFontMetrics,
    visibleInZOrder: () => [],
  };
});

const SCENE = [
  createElement({
    type: "rectangle",
    id: "r",
    width: 100,
    height: 60,
    strokeColor: "#1e1e1e",
    fillColor: "#a5d8ff",
  }),
  createElement({
    type: "ellipse",
    id: "e",
    x: 150,
    width: 120,
    height: 80,
    strokeColor: "#e03131",
    text: "inside",
  }),
  createElement({
    type: "arrow",
    id: "a",
    y: 120,
    width: 120,
    height: 40,
    strokeColor: "#1e1e1e",
    points: [
      [0, 0],
      [120, 40],
    ],
    endArrowhead: "triangle",
    text: "label",
  }),
  createElement({
    type: "text",
    id: "t",
    y: 200,
    width: 90,
    height: 25,
    strokeColor: "#ffffff",
    text: "white text",
  }),
];

/** Pretends the app is shown in a theme: <html data-theme> and the cookie. */
function appIn(theme: "light" | "dark") {
  vi.stubGlobal("document", {
    cookie: `theme=${theme}`,
    documentElement: { dataset: { theme }, getAttribute: () => theme },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SVG export in light and dark mode", () => {
  for (const background of [true, false]) {
    it(`gives byte-identical text (background ${background})`, () => {
      const options = { scale: 1, background, padding: 16 };
      appIn("light");
      const light = sceneSvg(SCENE, options);
      appIn("dark");
      const dark = sceneSvg(SCENE, options);
      expect(dark).toBe(light);
      expect(light).toBe(
        elementsToSvg(
          SCENE,
          {
            ...options,
            background: background ? EXPORT_BACKGROUND : null,
            labelBackground: EXPORT_BACKGROUND,
          },
          { measureText: fakeMeasure, wrapText: fakeWrapText, fontMetrics: fakeFontMetrics },
        ),
      );
    });
  }

  it("writes stored colors, never dark-mapped ones", () => {
    appIn("dark");
    const svg = sceneSvg(SCENE, { scale: 1, background: true, padding: 0 });
    expect(svg).toContain("#1e1e1e");
    expect(svg).toContain("#ffffff");
    expect(svg).not.toContain("#121212");
  });
});

describe("export and thumbnail code never sees the user's theme (source guard)", () => {
  const FILES = [
    "features/export/lib/svg.ts",
    "features/export/lib/png.ts",
    "features/export/components/ExportStage.tsx",
    "features/thumbnail/lib/make-thumbnail.ts",
  ];
  const webRoot = fileURLToPath(new URL("../../../", import.meta.url));

  it.each(FILES)("%s imports no theme mapping, theme hook or cookie", (file) => {
    const source = readFileSync(webRoot + file, "utf8");
    for (const forbidden of [
      "theme-color",
      "themeColor",
      "useTheme",
      "useRenderTheme",
      "ThemeProvider",
      "theme-cookie",
      "document.cookie",
      "data-theme",
      '"dark"',
    ]) {
      expect(source, `${file} uses ${forbidden}`).not.toContain(forbidden);
    }
  });

  it("ExportStage always renders light", () => {
    const source = readFileSync(webRoot + "features/export/components/ExportStage.tsx", "utf8");
    expect(source).toContain('<RenderThemeContext.Provider value="light">');
    expect(source).toContain('theme="light"');
    expect(source).toContain("EXPORT_BACKGROUND");
  });
});
