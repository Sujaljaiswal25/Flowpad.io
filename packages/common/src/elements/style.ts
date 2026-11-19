import { z } from "zod";
import { ELEMENT_LIMITS } from "./element.js";
import type { CanvasElement, ElementType } from "./element.js";

// Style changes from the style panel (PRD ED-15, ED-16, ED-17; LLD 3.1). Only these 11 fields
// can be changed, and each only on the element types where it means something.

export const STYLE_FIELDS = [
  "strokeColor",
  "fillColor",
  "strokeWidth",
  "strokeStyle",
  "opacity",
  "fontSize",
  "fontFamily",
  "textAlign",
  "roundness",
  "startArrowhead",
  "endArrowhead",
] as const;
export type StyleField = (typeof STYLE_FIELDS)[number];

/** Text never gets smaller than this (also the Transformer's minimum). */
export const MIN_FONT_SIZE = 8;
/** Font size used when an element has none yet. */
export const DEFAULT_FONT_SIZE = 20;

const ARROWHEAD = z.enum(["arrow", "triangle"]).nullable();

const FIELD_SCHEMAS = {
  strokeColor: z
    .string()
    .min(1)
    .refine((v) => v !== "transparent"),
  fillColor: z.string().min(1),
  strokeWidth: z.number().positive(),
  strokeStyle: z.enum(["solid", "dashed", "dotted"]),
  opacity: z.number().min(0).max(100),
  fontSize: z.number().min(MIN_FONT_SIZE),
  fontFamily: z.string().min(1),
  textAlign: z.enum(["left", "center", "right"]),
  // Corner radius: null is sharp; Konva and the SVG export clamp it to half the shorter side.
  roundness: z.number().finite().min(0).max(ELEMENT_LIMITS.maxCoordinate).nullable(),
  startArrowhead: ARROWHEAD,
  endArrowhead: ARROWHEAD,
} satisfies Record<StyleField, z.ZodType>;

export type StylePatch = Partial<{ [K in StyleField]: z.infer<(typeof FIELD_SCHEMAS)[K]> }>;

const STROKE = ["strokeColor", "strokeWidth", "strokeStyle"] as const;
const FONT = ["fontSize", "fontFamily", "textAlign"] as const;

const SHAPE = [...STROKE, "fillColor", "opacity", ...FONT] as const;
const HEADS = ["startArrowhead", "endArrowhead"] as const;

const FIELDS_BY_TYPE: Record<ElementType, readonly StyleField[]> = {
  rectangle: [...SHAPE, "roundness"],
  diamond: SHAPE,
  ellipse: SHAPE,
  text: ["strokeColor", "opacity", ...FONT],
  arrow: [...STROKE, "opacity", ...FONT, ...HEADS],
  line: [...STROKE, "opacity"],
  freedraw: [...STROKE, "opacity"],
  image: ["opacity"],
};

/** Whether a style field means something for an element type (e.g. no fill on lines). */
export function styleFieldApplies(type: ElementType, field: StyleField): boolean {
  return FIELDS_BY_TYPE[type].includes(field);
}

/** The allowed and valid fields of a patch; anything else is dropped. */
export function validStylePatch(patch: Readonly<Record<string, unknown>>): StylePatch {
  const valid: Record<string, unknown> = {};
  for (const field of STYLE_FIELDS) {
    if (!(field in patch)) continue;
    const result = FIELD_SCHEMAS[field].safeParse(patch[field]);
    if (result.success) valid[field] = result.data;
  }
  return valid as StylePatch;
}

/**
 * Copies of the elements with the patch applied, for those that actually change (their
 * version is untouched; commit bumps it). Unknown keys and invalid values are ignored, each
 * field lands only where styleFieldApplies, and tombstones are skipped. A missing arrowhead
 * equals null, so removing a head that is not there changes nothing. A text element whose
 * fontSize changes is scaled by the font-size ratio, keeping its top-left.
 */
export function applyStyle(elements: Iterable<CanvasElement>, patch: StylePatch): CanvasElement[] {
  const valid = validStylePatch(patch);
  const fields = (Object.keys(valid) as StyleField[]).filter((f) => valid[f] !== undefined);
  const changed: CanvasElement[] = [];

  for (const element of elements) {
    if (element.isDeleted) continue;
    const next: Record<string, unknown> = { ...element };
    let didChange = false;
    for (const field of fields) {
      if (!styleFieldApplies(element.type, field)) continue;
      // A missing optional field (an arrowhead) means the same as null.
      if ((next[field] ?? null) === valid[field]) continue;
      next[field] = valid[field];
      didChange = true;
    }
    if (!didChange) continue;

    if (element.type === "text" && next.fontSize !== element.fontSize) {
      const ratio = (next.fontSize as number) / (element.fontSize ?? DEFAULT_FONT_SIZE);
      next.width = element.width * ratio;
      next.height = element.height * ratio;
    }
    // Without a text measurement this ratio is the best estimate; the web editor re-measures
    // text with the real font (fontSize and fontFamily changes) before committing.
    changed.push(next as CanvasElement);
  }
  return changed;
}
