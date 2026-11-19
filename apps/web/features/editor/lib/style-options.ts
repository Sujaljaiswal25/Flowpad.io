import { ELEMENT_LIMITS } from "@repo/common";
import { FONT_STACKS } from "./fonts";

// Every choice the style panel offers, in one place (PRD ED-15, ED-16).

export interface StyleOption<T> {
  value: T;
  label: string;
}

export const STROKE_COLORS: readonly StyleOption<string>[] = [
  { value: "#1e1e1e", label: "Black" },
  { value: "#e03131", label: "Red" },
  { value: "#2f9e44", label: "Green" },
  { value: "#1971c2", label: "Blue" },
  { value: "#f08c00", label: "Orange" },
  { value: "#9c36b5", label: "Violet" },
  { value: "#0c8599", label: "Teal" },
  { value: "#c2255c", label: "Pink" },
  { value: "#868e96", label: "Gray" },
  { value: "#ffffff", label: "White" },
];

export const FILL_COLORS: readonly StyleOption<string>[] = [
  { value: "transparent", label: "Transparent" },
  { value: "#ffc9c9", label: "Light red" },
  { value: "#b2f2bb", label: "Light green" },
  { value: "#a5d8ff", label: "Light blue" },
  { value: "#ffec99", label: "Light yellow" },
  { value: "#eebefa", label: "Light violet" },
  { value: "#99e9f2", label: "Light teal" },
  { value: "#ffd8a8", label: "Light orange" },
  { value: "#e9ecef", label: "Light gray" },
  { value: "#1e1e1e", label: "Black" },
];

export const STROKE_WIDTHS: readonly StyleOption<number>[] = [
  { value: 1, label: "Thin" },
  { value: 2, label: "Medium" },
  { value: 4, label: "Thick" },
];

export const STROKE_STYLES: readonly StyleOption<"solid" | "dashed" | "dotted">[] = [
  { value: "solid", label: "Solid" },
  { value: "dashed", label: "Dashed" },
  { value: "dotted", label: "Dotted" },
];

export const FONT_SIZES: readonly StyleOption<number>[] = [
  { value: 16, label: "S" },
  { value: 20, label: "M" },
  { value: 28, label: "L" },
  { value: 36, label: "XL" },
];

export const FONT_FAMILIES: readonly StyleOption<string>[] = [
  { value: FONT_STACKS.sans, label: "Sans" },
  { value: FONT_STACKS.serif, label: "Serif" },
  { value: FONT_STACKS.mono, label: "Mono" },
];

export const TEXT_ALIGNS: readonly StyleOption<"left" | "center" | "right">[] = [
  { value: "left", label: "Left" },
  { value: "center", label: "Center" },
  { value: "right", label: "Right" },
];

// Corners (rectangles) and arrowheads (arrows): the panel uses string ids; lib/style.ts maps
// them to the stored values below (PRD ED-17).

/** "Rounded": a fixed corner radius in scene units. */
export const ROUNDED_RADIUS = 12;
/**
 * "Pill": the largest valid radius. Konva, the SVG export and the geometry clamp it to half
 * the shorter side, so the ends are half circles at any legal size.
 */
export const PILL_ROUNDNESS = ELEMENT_LIMITS.maxCoordinate;

export type CornerChoice = "sharp" | "rounded" | "pill";
export const CORNERS: readonly StyleOption<CornerChoice>[] = [
  { value: "sharp", label: "Sharp" },
  { value: "rounded", label: "Rounded" },
  { value: "pill", label: "Pill" },
];

export type ArrowheadChoice = "none" | "arrow" | "triangle";
export const ARROWHEADS: readonly StyleOption<ArrowheadChoice>[] = [
  { value: "none", label: "None" },
  { value: "arrow", label: "Arrow" },
  { value: "triangle", label: "Triangle" },
];
