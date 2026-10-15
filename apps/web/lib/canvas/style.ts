import { DEFAULT_FONT_SIZE, STYLE_FIELDS, styleFieldApplies } from "@repo/common";
import type { CanvasElement, ElementType, StyleField, StylePatch } from "@repo/common";
import type { Tool } from "../store/tools";
import { isDrawTool } from "./draw-tool";
import { FONT_FAMILIES } from "./style-options";

// What the style panel shows: which elements or defaults it edits, and the common value of
// each field (or MIXED).

export const MIXED = Symbol("mixed");
export type Mixed = typeof MIXED;

export type CommonStyle = { [K in StyleField]?: StylePatch[K] | Mixed };

const DEFAULT_FONT_FAMILY = (FONT_FAMILIES[0] as { value: string }).value;

/** The value an element effectively uses (renderer defaults for missing text fields). */
function effectiveValue(element: CanvasElement, field: StyleField): unknown {
  const value = (element as Record<string, unknown>)[field];
  if (value !== undefined) return value;
  if (field === "fontSize") return DEFAULT_FONT_SIZE;
  if (field === "fontFamily") return DEFAULT_FONT_FAMILY;
  if (field === "textAlign") return element.type === "text" ? "left" : "center";
  return undefined;
}

/**
 * For each style field: the value shared by every element it applies to, MIXED when they
 * differ, or undefined when it applies to none of them.
 */
export function getCommonStyle(elements: readonly CanvasElement[]): CommonStyle {
  const result: Record<string, unknown> = {};
  for (const field of STYLE_FIELDS) {
    let value: unknown;
    let seen = false;
    for (const element of elements) {
      if (!styleFieldApplies(element.type, field)) continue;
      const current = effectiveValue(element, field);
      if (!seen) {
        value = current;
        seen = true;
      } else if (current !== value) {
        value = MIXED;
        break;
      }
    }
    if (seen) result[field] = value;
  }
  return result as CommonStyle;
}

export interface StyleTarget {
  /** "selection": changes go to the selected elements (and the defaults); "defaults": only to currentStyle. */
  mode: "selection" | "defaults";
  /** Element types being edited, in selection order. */
  types: ElementType[];
  /** Show the font controls (text elements or shapes holding text). */
  showText: boolean;
}

function holdsText(element: CanvasElement): boolean {
  return element.type === "text" || ("text" in element && !!element.text);
}

/** What the style panel edits right now, or null when it is hidden. */
export function styleTarget(state: {
  tool: Tool;
  selectedIds: ReadonlySet<string>;
  elements: ReadonlyMap<string, CanvasElement>;
}): StyleTarget | null {
  const selected: CanvasElement[] = [];
  for (const id of state.selectedIds) {
    const element = state.elements.get(id);
    if (element && !element.isDeleted) selected.push(element);
  }
  if (selected.length > 0) {
    return {
      mode: "selection",
      types: [...new Set(selected.map((el) => el.type))],
      showText: selected.some(holdsText),
    };
  }
  if (isDrawTool(state.tool)) return { mode: "defaults", types: [state.tool], showText: false };
  return null;
}

/** Fields the panel shows for a target. */
export function visibleFields(target: StyleTarget): Set<StyleField> {
  const fields = new Set<StyleField>();
  for (const field of STYLE_FIELDS) {
    const isFont = field === "fontSize" || field === "fontFamily" || field === "textAlign";
    if (isFont && !target.showText) continue;
    if (target.types.some((type) => styleFieldApplies(type, field))) fields.add(field);
  }
  return fields;
}
