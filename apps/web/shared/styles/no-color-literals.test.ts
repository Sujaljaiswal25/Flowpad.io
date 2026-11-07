import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Colour-literal guard for CSS (rule U1: UI colours only from tokens.css). ESLint does not
// read CSS, so this test does. It is a ratchet: every file that still has literals has an
// exact count in BASELINE; a count going up fails (new literal), a count going down fails
// too until the baseline is lowered (locks the progress in). TEMPORARY: U1.3 tokenizes
// these files and removes BASELINE entirely, so every file must then be at 0.

const webRoot = fileURLToPath(new URL("../../", import.meta.url));
const SCANNED = ["app", "features", "shared"];
const ALLOWED_FILES = new Set(["shared/styles/tokens.css"]);

// CSS named colours (CSS Color 4), minus transparent / currentColor / inherit and friends.
const NAMED_COLORS = [
  "aliceblue",
  "antiquewhite",
  "aqua",
  "aquamarine",
  "azure",
  "beige",
  "bisque",
  "black",
  "blanchedalmond",
  "blue",
  "blueviolet",
  "brown",
  "burlywood",
  "cadetblue",
  "chartreuse",
  "chocolate",
  "coral",
  "cornflowerblue",
  "cornsilk",
  "crimson",
  "cyan",
  "darkblue",
  "darkcyan",
  "darkgoldenrod",
  "darkgray",
  "darkgreen",
  "darkgrey",
  "darkkhaki",
  "darkmagenta",
  "darkolivegreen",
  "darkorange",
  "darkorchid",
  "darkred",
  "darksalmon",
  "darkseagreen",
  "darkslateblue",
  "darkslategray",
  "darkslategrey",
  "darkturquoise",
  "darkviolet",
  "deeppink",
  "deepskyblue",
  "dimgray",
  "dimgrey",
  "dodgerblue",
  "firebrick",
  "floralwhite",
  "forestgreen",
  "fuchsia",
  "gainsboro",
  "ghostwhite",
  "gold",
  "goldenrod",
  "gray",
  "green",
  "greenyellow",
  "grey",
  "honeydew",
  "hotpink",
  "indianred",
  "indigo",
  "ivory",
  "khaki",
  "lavender",
  "lavenderblush",
  "lawngreen",
  "lemonchiffon",
  "lightblue",
  "lightcoral",
  "lightcyan",
  "lightgoldenrodyellow",
  "lightgray",
  "lightgreen",
  "lightgrey",
  "lightpink",
  "lightsalmon",
  "lightseagreen",
  "lightskyblue",
  "lightslategray",
  "lightslategrey",
  "lightsteelblue",
  "lightyellow",
  "lime",
  "limegreen",
  "linen",
  "magenta",
  "maroon",
  "mediumaquamarine",
  "mediumblue",
  "mediumorchid",
  "mediumpurple",
  "mediumseagreen",
  "mediumslateblue",
  "mediumspringgreen",
  "mediumturquoise",
  "mediumvioletred",
  "midnightblue",
  "mintcream",
  "mistyrose",
  "moccasin",
  "navajowhite",
  "navy",
  "oldlace",
  "olive",
  "olivedrab",
  "orange",
  "orangered",
  "orchid",
  "palegoldenrod",
  "palegreen",
  "paleturquoise",
  "palevioletred",
  "papayawhip",
  "peachpuff",
  "peru",
  "pink",
  "plum",
  "powderblue",
  "purple",
  "rebeccapurple",
  "red",
  "rosybrown",
  "royalblue",
  "saddlebrown",
  "salmon",
  "sandybrown",
  "seagreen",
  "seashell",
  "sienna",
  "silver",
  "skyblue",
  "slateblue",
  "slategray",
  "slategrey",
  "snow",
  "springgreen",
  "steelblue",
  "tan",
  "teal",
  "thistle",
  "tomato",
  "turquoise",
  "violet",
  "wheat",
  "white",
  "whitesmoke",
  "yellow",
  "yellowgreen",
];

const LITERAL = new RegExp(
  `#[0-9a-f]{3,8}\\b|\\b(?:rgb|hsl)a?\\(|(?<![\\w-])(?:${NAMED_COLORS.join("|")})(?![\\w-])`,
  "gi",
);

/**
 * Current offenders (relative to apps/web) and their exact literal counts.
 * TEMPORARY: remove in U1.3.
 */
const BASELINE: Record<string, number> = {
  "app/page.module.css": 7,
  "features/ai/components/AiPanel.module.css": 24,
  "features/ai/components/AiSignInHint.module.css": 4,
  "features/collaboration/components/CanvasHeader.module.css": 20,
  "features/collaboration/components/MembersList.module.css": 13,
  "features/collaboration/components/PresenceList.module.css": 6,
  "features/collaboration/components/ShareDialog.module.css": 16,
  "features/dashboard/components/Dashboard.module.css": 43,
  "features/devtools/components/DevTools.module.css": 7,
  "features/editor/components/Canvas.module.css": 1,
  "features/editor/components/StylePanel.module.css": 20,
  "features/editor/components/Toolbar.module.css": 8,
  "features/editor/components/ZoomControls.module.css": 6,
  "features/export/components/ExportDialog.module.css": 8,
  "features/export/components/MainMenu.module.css": 11,
  "features/workspace/Editor.module.css": 1,
  "shared/ui/AuthForm.module.css": 17,
  "shared/ui/Modal.module.css": 21,
  "shared/ui/StatusMessage.module.css": 6,
};

function cssFiles(): string[] {
  return SCANNED.flatMap((dir) =>
    readdirSync(join(webRoot, dir), { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".css"))
      .map((file) => `${dir}/${file.replaceAll("\\", "/")}`),
  )
    .filter((file) => !ALLOWED_FILES.has(file))
    .sort();
}

/** Colour literals in declaration values, comments stripped. */
export function countColorLiterals(source: string): number {
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  let count = 0;
  for (const [, value] of css.matchAll(/:\s*([^;{}]+)[;}]/g)) {
    count += value!.match(LITERAL)?.length ?? 0;
  }
  return count;
}

function actualCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const file of cssFiles()) {
    const count = countColorLiterals(readFileSync(join(webRoot, file), "utf8"));
    if (count > 0) counts[file] = count;
  }
  return counts;
}

describe("countColorLiterals", () => {
  it("counts hex, rgb(), hsl() and named colours in values", () => {
    expect(
      countColorLiterals(
        "a { color: #fff; background: rgba(0, 0, 0, 0.1); border: 1px solid hsl(0 0% 50%); }",
      ),
    ).toBe(3);
    expect(countColorLiterals("a { color: white; outline: 2px solid Red }")).toBe(2);
  });

  it("allows keywords, tokens, comments and selectors", () => {
    expect(
      countColorLiterals(
        "/* #fff white */ .red:hover { color: currentColor; fill: transparent; " +
          "border-color: inherit; background: var(--bg-white); }",
      ),
    ).toBe(0);
  });
});

describe("CSS colour literals (ratchet)", () => {
  it("match the baseline exactly (no new literals; lower the baseline after a fix)", () => {
    expect(actualCounts()).toEqual(BASELINE);
  });
});
