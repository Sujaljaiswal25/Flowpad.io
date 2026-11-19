import { describe, expect, it } from "vitest";
import type { CanvasElement } from "../../elements/element.js";
import { createElement } from "../../elements/element-factory.js";
import { fakeFontMetrics, fakeMeasure, fakeWrapText } from "../../fake-measure.js";
import { TEXT_LINE_HEIGHT } from "../../elements/fonts.js";
import { getExportBounds } from "../../geometry/render-bounds.js";
import { elementsToSvg } from "./elements-to-svg.js";
import type { SvgOptions } from "./elements-to-svg.js";

const deps = { measureText: fakeMeasure, wrapText: fakeWrapText, fontMetrics: fakeFontMetrics };
const OPTIONS: SvgOptions = { padding: 0, background: null, scale: 1 };
const svg = (elements: CanvasElement[], options: Partial<SvgOptions> = {}) =>
  elementsToSvg(elements, { ...OPTIONS, ...options }, deps);
/** The markup inside the root <svg> element. */
const body = (elements: CanvasElement[], options: Partial<SvgOptions> = {}) =>
  svg(elements, options)
    .replace(/^<svg[^>]*>/, "")
    .replace(/<\/svg>$/, "");

const make = (input: Record<string, unknown>) =>
  createElement({
    id: "x",
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    ...input,
  } as never) as CanvasElement;

/** A PNG signature plus the start of an IHDR chunk: passes checkImageDataUri. */
const PNG_SRC = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==";

const LINE = 20 * TEXT_LINE_HEIGHT;
/** Baseline below the line center at 20 px with the fake metrics: (16 - 4) / 2. */
const BASE = 6;

describe("elementsToSvg: element types", () => {
  it("rectangle", () => {
    expect(body([make({ type: "rectangle", fillColor: "#ffc9c9" })])).toMatchInlineSnapshot(
      `"<g transform="translate(10 20)"><rect width="100" height="50" fill="#ffc9c9" stroke="#1e1e1e" stroke-width="2"/></g>"`,
    );
  });

  it("rounded rectangle: rx clamped to half the shorter side (as Konva)", () => {
    expect(body([make({ type: "rectangle", roundness: 12 })])).toContain(' rx="12"');
    expect(body([make({ type: "rectangle", roundness: 400 })])).toContain(' rx="25"');
    expect(body([make({ type: "rectangle", roundness: 0 })])).not.toContain("rx=");
    // Pill: pre-clamped, and no ry (it defaults to rx), so SVG cannot clamp rx and ry
    // separately and turn the stadium into an ellipse.
    const pill = body([make({ type: "rectangle", roundness: 10_000_000 })]);
    expect(pill).toContain(' rx="25"');
    expect(pill).not.toContain("ry=");
  });

  it("ellipse", () => {
    expect(body([make({ type: "ellipse" })])).toMatchInlineSnapshot(
      `"<g transform="translate(10 20)"><ellipse cx="50" cy="25" rx="50" ry="25" fill="none" stroke="#1e1e1e" stroke-width="2"/></g>"`,
    );
  });

  it("diamond", () => {
    expect(body([make({ type: "diamond" })])).toMatchInlineSnapshot(
      `"<g transform="translate(10 20)"><polygon points="50,0 100,25 50,50 0,25" fill="none" stroke="#1e1e1e" stroke-width="2" stroke-linejoin="round"/></g>"`,
    );
  });

  it("line", () => {
    const line = make({
      type: "line",
      width: 30,
      height: 40,
      points: [
        [0, 0],
        [30, 40],
      ],
    });
    expect(body([line])).toMatchInlineSnapshot(
      `"<g transform="translate(10 20)"><polyline points="0,0 30,40" fill="none" stroke="#1e1e1e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>"`,
    );
  });

  it("freedraw: the Konva tension path", () => {
    const stroke = make({
      type: "freedraw",
      width: 20,
      height: 10,
      points: [
        [0, 0],
        [10, 10],
        [20, 0],
      ],
    });
    const out = body([stroke]);
    expect(out).toContain('d="M0 0 Q6 10 10 10 Q14 10 20 0"');
    expect(out).toMatchInlineSnapshot(
      `"<g transform="translate(10 20)"><path d="M0 0 Q6 10 10 10 Q14 10 20 0" fill="none" stroke="#1e1e1e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>"`,
    );
  });

  it("arrow with heads at both ends (no <marker>)", () => {
    const arrow = make({
      type: "arrow",
      width: 100,
      height: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
      startArrowhead: "triangle",
      endArrowhead: "arrow",
    });
    const out = body([arrow]);
    expect(out).not.toContain("marker");
    expect(out).toMatch(/<polygon [^>]*fill="#1e1e1e"/); // triangle: closed and filled
    expect(out).toMatch(/<polyline [^>]*fill="none"/); // arrow: open chevron
    expect(out).toMatchInlineSnapshot(
      `"<g transform="translate(10 20)"><path d="M0 0 L100 0" fill="none" stroke="#1e1e1e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><polygon points="17.321,10 0,0 17.321,-10" fill="#1e1e1e" stroke="#1e1e1e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="82.679,-10 100,0 82.679,10" fill="none" stroke="#1e1e1e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>"`,
    );
  });

  it("arrow without heads draws only the line", () => {
    const arrow = make({
      type: "arrow",
      points: [
        [0, 0],
        [100, 0],
      ],
      endArrowhead: null,
    });
    expect(body([arrow])).not.toMatch(/<polygon|<polyline/);
  });

  it("arrow label: centered at the midpoint, over a box in the label background", () => {
    const arrow = make({
      type: "arrow",
      x: 0,
      y: 0,
      width: 100,
      height: 0,
      strokeWidth: 0,
      points: [
        [0, 0],
        [100, 0],
      ],
      text: "abcd",
    });
    const out = body([arrow], { labelBackground: "#f8f9fa" });
    // fakeMeasure: 4 chars x 10 px = 40 wide, one line high; 4 px padding.
    expect(out).toContain(
      `<rect x="26" y="${-LINE / 2 - 4}" width="48" height="${LINE + 8}" fill="#f8f9fa"/>`,
    );
    expect(out).toContain(`<tspan x="50" y="${BASE}">abcd</tspan>`);
    expect(out).toContain('text-anchor="middle"');
    expect(body([arrow])).toContain('fill="#ffffff"/>'); // default label background
  });

  it("text element: one tspan per line with explicit x and y, line height 1.25", () => {
    const text = make({ type: "text", width: 0, height: 3 * LINE, text: "one\ntwo\nthree" });
    const out = body([text]);
    expect(out).toContain(`<tspan x="0" y="${LINE / 2 + BASE}">one</tspan>`);
    expect(out).toContain(`<tspan x="0" y="${LINE * 1.5 + BASE}">two</tspan>`);
    expect(out).toContain(`<tspan x="0" y="${LINE * 2.5 + BASE}">three</tspan>`);
    expect(out).not.toContain("dy=");
    expect(out).toContain('font-family="Inter, system-ui, sans-serif"');
    expect(out).not.toContain("dominant-baseline"); // alphabetic baseline, placed like Konva
    expect(out).toContain('xml:space="preserve"');
    expect(out).toMatchInlineSnapshot(
      `"<g transform="translate(10 20)"><text font-family="Inter, system-ui, sans-serif" font-size="20" fill="#1e1e1e" text-anchor="start" xml:space="preserve"><tspan x="0" y="18.5">one</tspan><tspan x="0" y="43.5">two</tspan><tspan x="0" y="68.5">three</tspan></text></g>"`,
    );
  });

  it("text alignment within the element width (or the longest line)", () => {
    const at = (textAlign: string, width = 200) =>
      body([make({ type: "text", width, text: "ab", textAlign })]);
    expect(at("left")).toMatch(/<text [^>]*text-anchor="start"[^>]*><tspan x="0"/);
    expect(at("center")).toMatch(/text-anchor="middle"[^>]*><tspan x="100"/);
    expect(at("right")).toMatch(/text-anchor="end"[^>]*><tspan x="200"/);
    // No width: Konva aligns to the longest line (fakeMeasure: "abcd" is 40 px).
    expect(
      body([make({ type: "text", width: 0, text: "ab\nabcd", textAlign: "right" })]),
    ).toContain('<tspan x="40"');
  });

  it("shape text: wrapped with wrapText in the text box, centered, never clipped", () => {
    // Text box 100 - 16 = 84 wide; 20 chars x 10 px = 200 px -> 3 lines; overflows 50 px.
    const rect = make({ type: "rectangle", text: "aaaaaaaaaaaaaaaaaaaa" });
    const out = body([rect]);
    const top = 25 - (3 * LINE) / 2;
    expect(out).toContain(`<tspan x="50" y="${top + LINE / 2 + BASE}">aaaaaaa</tspan>`);
    expect(out).toContain(`<tspan x="50" y="${top + LINE * 1.5 + BASE}">aaaaaa</tspan>`);
    expect(out).toContain(`<tspan x="50" y="${top + LINE * 2.5 + BASE}">aaaaaaa</tspan>`);
    expect(top).toBeLessThan(0);
    expect(out).not.toMatch(/clip/i);
  });
});

describe("elementsToSvg: styles", () => {
  it("rotation: translate to x, y and rotate in degrees around the local center", () => {
    const out = body([make({ type: "rectangle", angle: Math.PI / 2 })]);
    expect(out).toContain('<g transform="translate(10 20) rotate(90 50 25)">');
    expect(body([make({ type: "rectangle" })])).toContain('<g transform="translate(10 20)">');
  });

  it("opacity as fill-opacity and stroke-opacity on the group (per paint, like Konva)", () => {
    const out = body([make({ type: "rectangle", opacity: 40 })]);
    expect(out).toContain('fill-opacity="0.4" stroke-opacity="0.4"');
    expect(body([make({ type: "rectangle" })])).not.toContain("opacity");
  });

  it("dashed and dotted strokes", () => {
    expect(body([make({ type: "rectangle", strokeStyle: "dashed" })])).toContain(
      'stroke-dasharray="8 6"',
    );
    expect(body([make({ type: "ellipse", strokeStyle: "dotted" })])).toContain(
      'stroke-dasharray="2 6"',
    );
    expect(body([make({ type: "rectangle" })])).not.toContain("dasharray");
  });

  it("transparent fill becomes fill=none", () => {
    expect(body([make({ type: "rectangle" })])).toContain('fill="none"');
    expect(body([make({ type: "ellipse", fillColor: "#a5d8ff" })])).toContain('fill="#a5d8ff"');
  });
});

describe("elementsToSvg: document", () => {
  it("viewBox from the export bounds plus padding, size from the bounds times scale", () => {
    const rect = make({ type: "rectangle", x: -10.5, y: 20, width: 100, height: 50 });
    const out = svg([rect], { padding: 10, scale: 2 });
    const b = getExportBounds([rect], 10, fakeMeasure);
    expect(b).toEqual({ minX: -21.5, minY: 9, maxX: 100.5, maxY: 81 });
    expect(
      out.startsWith(
        '<svg xmlns="http://www.w3.org/2000/svg" width="244" height="144" viewBox="-21.5 9 122 72">',
      ),
    ).toBe(true);
  });

  it("adds a background rect covering the viewBox only when asked", () => {
    const rect = make({ type: "rectangle" });
    expect(body([rect], { background: "#ffffff" })).toMatch(
      /^<rect x="9" y="19" width="102" height="52" fill="#ffffff"\/>/,
    );
    expect(body([rect])).not.toMatch(/^<rect/);
  });

  it("skips tombstones and sorts by zIndex, then id", () => {
    const out = body([
      make({ type: "rectangle", id: "b", zIndex: 2, fillColor: "#000002" }),
      make({ type: "rectangle", id: "gone", zIndex: 1, fillColor: "#00000d", isDeleted: true }),
      make({ type: "rectangle", id: "c", zIndex: 1, fillColor: "#000003" }),
      make({ type: "rectangle", id: "a", zIndex: 1, fillColor: "#000001" }),
    ]);
    const fills = [...out.matchAll(/fill="(#00000\w)"/g)].map((m) => m[1]);
    expect(fills).toEqual(["#000001", "#000003", "#000002"]);
  });

  it("image: <image> stretched to the box, inside the rotated group", () => {
    expect(body([make({ type: "image", src: PNG_SRC, angle: Math.PI / 2 })])).toBe(
      `<g transform="translate(10 20) rotate(90 50 25)"><image href="${PNG_SRC}" width="100" height="50" preserveAspectRatio="none"/></g>`,
    );
  });

  it("image: opacity on the <image> element, not fill/stroke-opacity on the group", () => {
    const out = body([make({ type: "image", src: PNG_SRC, opacity: 40 })]);
    expect(out).toContain('<image href="data:image/png;base64,');
    expect(out).toContain(' opacity="0.4"');
    expect(out).not.toContain("fill-opacity");
    expect(out).not.toContain("stroke-opacity");
  });

  it("image: counts in the bounds", () => {
    const image = make({ type: "image", src: PNG_SRC, x: -30, y: -40 });
    expect(svg([image])).toContain('viewBox="-30 -40 100 50"');
  });

  it("skips images without a valid src and elements with non-finite numbers", () => {
    const image = make({ type: "image", src: "data:image/png;base64,AAAA" });
    const noSrc = make({ type: "image", id: "no-src" });
    const broken = make({ type: "rectangle", id: "nan", width: Number.NaN });
    const brokenPoint = make({
      type: "line",
      id: "inf",
      points: [
        [0, 0],
        [Infinity, 1],
      ],
    });
    expect(body([image, noSrc, broken, brokenPoint])).toBe("");
    const ok = make({ type: "rectangle" });
    expect(svg([ok, broken])).toBe(svg([ok]));
  });

  it("an empty scene is an empty, valid SVG", () => {
    expect(svg([])).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"></svg>');
  });

  it("does not add ids", () => {
    expect(svg([make({ type: "rectangle", id: "secret-id" })])).not.toContain("secret-id");
  });
});

describe("elementsToSvg: untrusted input", () => {
  it("never writes an image src that fails the full check (URLs, SVG, injected quotes)", () => {
    const evil = [
      "https://example.com/track.png",
      "javascript:alert(1)",
      "data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+",
      // A valid head (passes the schema), then attribute injection.
      `${PNG_SRC.slice(0, -2)}" onload="alert(1)`,
      `${PNG_SRC}<script>`,
    ];
    const out = body(evil.map((src, i) => make({ type: "image", id: `i${i}`, src })));
    expect(out).toBe("");
  });

  it("escapes the image href attribute", () => {
    const out = body([make({ type: "image", src: PNG_SRC })]);
    const href = /href="([^"]*)"/.exec(out)?.[1];
    expect(href).toBe(PNG_SRC);
    // Only the expected attributes, each value free of quotes and markup.
    expect(out).toMatch(
      /^<g transform="[^"<>&]*"><image href="[^"<>&]*" width="100" height="50" preserveAspectRatio="none"\/><\/g>$/,
    );
  });

  it("escapes text", () => {
    const out = body([make({ type: "text", text: "</text><script>alert(1)</script> & \"'" })]);
    expect(out).not.toContain("<script");
    expect(out).toContain("&lt;/text&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;&apos;");
  });

  it("strips characters that are invalid in XML", () => {
    const out = body([make({ type: "text", text: "a\u0000b￾c\uD800d 😀" })]);
    expect(out).toContain(">abcd 😀</tspan>");
  });

  it("sanitizes colors in every color attribute", () => {
    const evil = 'red" onload="alert(1)';
    const out = svg(
      [
        make({ type: "rectangle", strokeColor: evil, fillColor: evil }),
        make({ type: "text", id: "t", strokeColor: evil, text: "x" }),
        make({
          type: "arrow",
          id: "a",
          strokeColor: evil,
          points: [
            [0, 0],
            [9, 0],
          ],
          endArrowhead: "triangle",
          text: "l",
        }),
      ],
      { background: evil, labelBackground: evil },
    );
    expect(out).not.toContain("onload");
    expect(out).not.toContain("alert");
    expect(out).toContain('stroke="#1e1e1e"'); // stroke falls back to the default color
  });

  it("sanitizes font families", () => {
    const out = body([make({ type: "text", text: "x", fontFamily: `Evil"><script>x</script>` })]);
    expect(out).not.toContain("<script");
    expect(out).toContain('font-family="Evilscriptxscript"');
  });
});
