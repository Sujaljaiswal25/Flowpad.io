import type { Bounds } from "../../geometry/bounds.js";
import type { CanvasElement } from "../../elements/element.js";
import { fontSizeOf, fontStackOf, TEXT_LINE_HEIGHT } from "../../elements/fonts.js";
import { checkImageDataUri } from "../../elements/image.js";
import { getArrowheadPoints, getDiamondPoints } from "../../geometry/geometry.js";
import { exportPixelSize, getExportBounds } from "../../geometry/render-bounds.js";
import {
  ARROW_LABEL_PADDING,
  arrowLabelLayout,
  hasTextFields,
  shapeTextLayout,
} from "../../elements/text-layout.js";
import type { FontMetrics, LocalRect, MeasureText, WrapText } from "../../elements/text-layout.js";
import { escapeXml, sanitizeColor, sanitizeFontFamily } from "./escape.js";
import { tensionPath } from "./tension-path.js";

// SVG export (PRD EXP-4, LLD 9). Pure, no DOM: text measurement and wrapping are passed in.
// Each element mirrors its Konva renderer (components/editor/elements): a group translated to
// x, y and rotated around the local center, then the same shapes in local box coordinates,
// built from the same geometry helpers. Output is minimal: no ids, no <marker>, no clipping.

export interface SvgOptions {
  /** Scene units around the content. */
  padding: number;
  /** Background color, or null for a transparent image. */
  background: string | null;
  /** width and height are the bounds times this; the viewBox stays in scene units. */
  scale: number;
  /** The box behind arrow labels (the canvas background, CANVAS_BACKGROUND). */
  labelBackground?: string;
}

export interface SvgDeps {
  measureText: MeasureText;
  wrapText: WrapText;
  /** Places each line's alphabetic baseline exactly where Konva.Text draws it. */
  fontMetrics: FontMetrics;
}

type LocalPoint = readonly [number, number];
type Arrow = Extract<CanvasElement, { type: "arrow" }>;
type TextAlign = "left" | "center" | "right";

const DEFAULT_STROKE = "#1e1e1e";
const DEFAULT_LABEL_BACKGROUND = "#ffffff";
const FREEDRAW_TENSION = 0.4;
const DASH: Record<CanvasElement["strokeStyle"], string | null> = {
  solid: null,
  dashed: "8 6",
  dotted: "2 6",
};
const ANCHOR: Record<TextAlign, string> = { left: "start", center: "middle", right: "end" };
const ALIGN_FRACTION: Record<TextAlign, number> = { left: 0, center: 0.5, right: 1 };

/** A number rounded to 3 decimals, without "-0". */
function num(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return String(Object.is(r, -0) ? 0 : r);
}

/** Attributes, escaped; null and undefined values are left out. */
function attrs(values: Record<string, string | number | null | undefined>): string {
  let out = "";
  for (const [name, value] of Object.entries(values)) {
    if (value === null || value === undefined) continue;
    out += ` ${name}="${escapeXml(typeof value === "number" ? num(value) : value)}"`;
  }
  return out;
}

const tag = (name: string, values: Record<string, string | number | null | undefined>) =>
  `<${name}${attrs(values)}/>`;

const pointList = (points: readonly { x: number; y: number }[]) =>
  points.map((p) => `${num(p.x)},${num(p.y)}`).join(" ");

const strokeColor = (el: CanvasElement) => sanitizeColor(el.strokeColor, DEFAULT_STROKE);

/** Stroke and fill as Konva's strokeProps: a transparent fill draws no fill. */
function strokeAttrs(el: CanvasElement, withFill: boolean) {
  const fill =
    withFill && el.fillColor !== "transparent" ? sanitizeColor(el.fillColor, "none") : "none";
  return {
    fill: fill === "transparent" ? "none" : fill,
    stroke: strokeColor(el),
    "stroke-width": el.strokeWidth,
    "stroke-dasharray": DASH[el.strokeStyle],
  };
}

const ROUND = { "stroke-linecap": "round", "stroke-linejoin": "round" } as const;

/** Every number in the element (fields, points, binding anchors) is finite. */
function allFinite(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(allFinite);
  if (value && typeof value === "object") return Object.values(value).every(allFinite);
  return true;
}

/**
 * Lines of text as <text> with one <tspan> per line (explicit x and y, no dy), aligned at
 * `rect` like Konva.Text with that x, width and align. Like Konva 10 (non-legacy text), each
 * line's alphabetic baseline sits at the line center plus (ascent - descent) / 2, which
 * centers the font box in the line. (dominant-baseline="central" is NOT equivalent: browsers
 * use the font's ideographic baselines for it, e.g. Segoe UI's, and the text moves.)
 */
function textBlock(
  el: CanvasElement,
  lines: readonly string[],
  rect: LocalRect,
  align: TextAlign,
  deps: SvgDeps,
) {
  const text = hasTextFields(el) ? el : undefined;
  const fontSize = fontSizeOf(text?.fontSize);
  const fontFamily = fontStackOf(text?.fontFamily);
  const lineHeight = fontSize * TEXT_LINE_HEIGHT;
  const { ascent, descent } = deps.fontMetrics(fontSize, fontFamily);
  const baseline = (ascent - descent) / 2 + lineHeight / 2;
  const x = rect.x + rect.width * ALIGN_FRACTION[align];
  const spans = lines
    .map(
      (line, i) =>
        `<tspan${attrs({ x, y: rect.y + lineHeight * i + baseline })}>${escapeXml(line)}</tspan>`,
    )
    .join("");
  const open = attrs({
    "font-family": sanitizeFontFamily(fontFamily),
    "font-size": fontSize,
    fill: strokeColor(el),
    "text-anchor": ANCHOR[align],
    "xml:space": "preserve",
  });
  return `<text${open}>${spans}</text>`;
}

function shapeText(el: CanvasElement, deps: SvgDeps): string {
  if (!hasTextFields(el) || !el.text) return "";
  const layout = shapeTextLayout(el, el.text, deps.measureText);
  const lines = deps.wrapText(
    el.text,
    fontSizeOf(el.fontSize),
    fontStackOf(el.fontFamily),
    layout.width,
  );
  return textBlock(el, lines, layout, el.textAlign ?? "center", deps);
}

function arrowLabel(el: Arrow, options: SvgOptions, deps: SvgDeps): string {
  if (!el.text) return "";
  const layout = arrowLabelLayout(el, el.text, deps.measureText);
  const pad = ARROW_LABEL_PADDING;
  const box = tag("rect", {
    x: layout.x - pad,
    y: layout.y - pad,
    width: layout.width + pad * 2,
    height: layout.height + pad * 2,
    fill: sanitizeColor(
      options.labelBackground ?? DEFAULT_LABEL_BACKGROUND,
      DEFAULT_LABEL_BACKGROUND,
    ),
  });
  return box + textBlock(el, el.text.split("\n"), layout, el.textAlign ?? "center", deps);
}

const polylinePoints = (points: readonly LocalPoint[]) =>
  pointList(points.map(([x, y]) => ({ x, y })));

function linePath(points: readonly LocalPoint[]): string {
  return points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${num(x)} ${num(y)}`).join(" ");
}

function arrowheads(el: Arrow): string {
  const points = el.points ?? [];
  let out = "";
  for (const [end, kind] of [
    ["start", el.startArrowhead],
    ["end", el.endArrowhead],
  ] as const) {
    const head = kind ? getArrowheadPoints(points, end, kind, el.strokeWidth) : null;
    if (!head) continue;
    const color = strokeColor(el);
    // As in ArrowShape: no dash; a closed head is filled with the stroke color.
    out += tag(head.closed ? "polygon" : "polyline", {
      points: pointList(head.points),
      fill: head.closed ? color : "none",
      stroke: color,
      "stroke-width": el.strokeWidth,
      ...ROUND,
    });
  }
  return out;
}

/** The element's shapes in local box coordinates. */
function elementBody(el: CanvasElement, options: SvgOptions, deps: SvgDeps): string {
  switch (el.type) {
    case "rectangle": {
      // Konva clamps cornerRadius to 0..half the shorter side (Util._cornerRadii).
      const rx = Math.min(Math.max(el.roundness ?? 0, 0), Math.min(el.width, el.height) / 2);
      const rect = tag("rect", {
        width: el.width,
        height: el.height,
        rx: rx > 0 ? rx : null,
        ...strokeAttrs(el, true),
      });
      return rect + shapeText(el, deps);
    }
    case "ellipse":
      return (
        tag("ellipse", {
          cx: el.width / 2,
          cy: el.height / 2,
          rx: el.width / 2,
          ry: el.height / 2,
          ...strokeAttrs(el, true),
        }) + shapeText(el, deps)
      );
    case "diamond":
      return (
        tag("polygon", {
          points: pointList(getDiamondPoints(el)),
          ...strokeAttrs(el, true),
          "stroke-linejoin": "round",
        }) + shapeText(el, deps)
      );
    case "line":
      return tag("polyline", {
        points: polylinePoints(el.points ?? []),
        ...strokeAttrs(el, false),
        ...ROUND,
      });
    case "arrow":
      return (
        tag("path", { d: linePath(el.points ?? []), ...strokeAttrs(el, false), ...ROUND }) +
        arrowheads(el) +
        arrowLabel(el, options, deps)
      );
    case "freedraw":
      return tag("path", {
        d: tensionPath(el.points ?? [], FREEDRAW_TENSION),
        ...strokeAttrs(el, false),
        ...ROUND,
      });
    case "text": {
      if (!el.text) return "";
      const lines = el.text.split("\n");
      // Konva.Text with a width aligns within it; without one, within the longest line.
      const width =
        el.width > 0
          ? el.width
          : deps.measureText({
              text: el.text,
              fontSize: fontSizeOf(el.fontSize),
              fontFamily: fontStackOf(el.fontFamily),
            }).width;
      return textBlock(
        el,
        lines,
        { x: 0, y: 0, width, height: el.height },
        el.textAlign ?? "left",
        deps,
      );
    }
    case "image":
      // Like Konva.Image at width x height (stretched, no aspect fitting). fill-opacity and
      // stroke-opacity do not apply to images, so opacity sits on the <image> itself. Only
      // a src that passes the full check is written (drawable() filtered the rest out).
      return tag("image", {
        href: el.src,
        width: el.width,
        height: el.height,
        preserveAspectRatio: "none",
        opacity: el.opacity < 100 ? el.opacity / 100 : null,
      });
  }
}

function elementSvg(el: CanvasElement, options: SvgOptions, deps: SvgDeps): string {
  const content = elementBody(el, options, deps);
  if (!content) return "";
  const rotate =
    el.angle !== 0
      ? ` rotate(${num((el.angle * 180) / Math.PI)} ${num(el.width / 2)} ${num(el.height / 2)})`
      : "";
  // Konva applies group opacity per fill and per stroke (globalAlpha, perfectDrawEnabled
  // off), which is what inherited fill-opacity and stroke-opacity do; `opacity` on the group
  // would composite it as one layer instead.
  const alpha = el.opacity < 100 && el.type !== "image" ? el.opacity / 100 : null;
  const open = attrs({
    transform: `translate(${num(el.x)} ${num(el.y)})${rotate}`,
    "fill-opacity": alpha,
    "stroke-opacity": alpha,
  });
  return `<g${open}>${content}</g>`;
}

/**
 * Live, finite elements; an image only with a src that passes checkImageDataUri (untrusted
 * input: no URLs, no SVG, strict base64), so a broken image takes no room in the bounds.
 */
function drawable(el: CanvasElement): boolean {
  if (el.isDeleted || !allFinite(el)) return false;
  if (el.type === "image") return !!el.src && checkImageDataUri(el.src).ok;
  return true;
}

function svgOpen(bounds: Bounds | null, scale: number): string {
  if (!bounds) return `<svg${attrs({ xmlns: "http://www.w3.org/2000/svg", width: 0, height: 0 })}>`;
  const unit = exportPixelSize(bounds, 1);
  const size = exportPixelSize(bounds, scale);
  return `<svg${attrs({
    xmlns: "http://www.w3.org/2000/svg",
    width: size.width,
    height: size.height,
    viewBox: `${num(bounds.minX)} ${num(bounds.minY)} ${unit.width} ${unit.height}`,
  })}>`;
}

/**
 * The elements as a standalone SVG document: live, finite elements (images only with a valid src) in zIndex (then id) order,
 * viewBox from getExportBounds (render bounds plus padding, rounded up to whole pixels like
 * the PNG), width and height times `scale`, and an optional background rect.
 */
export function elementsToSvg(
  elements: Iterable<CanvasElement>,
  options: SvgOptions,
  deps: SvgDeps,
): string {
  const drawn = [...elements]
    .filter(drawable)
    .sort((a, b) => a.zIndex - b.zIndex || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const bounds = getExportBounds(drawn, options.padding, deps.measureText);
  let out = svgOpen(bounds, options.scale);
  if (bounds && options.background !== null) {
    const unit = exportPixelSize(bounds, 1);
    out += tag("rect", {
      x: bounds.minX,
      y: bounds.minY,
      width: unit.width,
      height: unit.height,
      fill: sanitizeColor(options.background, DEFAULT_LABEL_BACKGROUND),
    });
  }
  for (const el of drawn) out += elementSvg(el, options, deps);
  return `${out}</svg>`;
}
