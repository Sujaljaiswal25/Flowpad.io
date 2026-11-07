import { exportPixelSize, getExportBounds } from "@repo/common";
import type { CanvasElement, MeasureText } from "@repo/common";
import { fitExportScale } from "./limits";
import type { ExportScale } from "./limits";

// Export dialog options (PRD EXP-6, LLD 9). Remembered in memory for this session only
// (never localStorage); "selected elements only" is never remembered.

export type ExportFormat = "png" | "svg";

export interface ExportOptions {
  format: ExportFormat;
  /** PNG only; SVG is vector and always 1. */
  scale: ExportScale;
  background: boolean;
  /** Scene units around the content. */
  padding: number;
  selectionOnly: boolean;
}

export const PADDING_PRESETS: readonly number[] = [0, 8, 16, 32];

export const DEFAULT_EXPORT_OPTIONS: Readonly<ExportOptions> = {
  format: "png",
  scale: 2,
  background: true,
  padding: 16,
  selectionOnly: false,
};

/**
 * Scenes with more elements get no live preview ("Preview skipped"). Serializing 3,000
 * dense elements takes about 40 ms in Node and well under 300 ms in the browser with real
 * measurement (task 2.4), so the preview stays responsive up to here.
 */
export const PREVIEW_MAX_ELEMENTS = 3000;

let remembered: ExportOptions = { ...DEFAULT_EXPORT_OPTIONS };

/** The options for a newly opened dialog: the last ones, with selection only always off. */
export function recallOptions(): ExportOptions {
  return { ...remembered, selectionOnly: false };
}

export function rememberOptions(options: ExportOptions): void {
  remembered = { ...options };
}

/** Back to the defaults (tests). */
export function forgetOptions(): void {
  remembered = { ...DEFAULT_EXPORT_OPTIONS };
}

/** What is actually exported: no selection only without a selection; SVG at scale 1. */
export function effectiveOptions(options: ExportOptions, hasSelection: boolean): ExportOptions {
  return {
    ...options,
    selectionOnly: options.selectionOnly && hasSelection,
    scale: options.format === "svg" ? 1 : options.scale,
  };
}

export type OutputSize = { width: number; height: number; scale: ExportScale } | { error: string };

/**
 * Output size in pixels for these elements and (effective) options, the same numbers the
 * export produces: PNG goes through the canvas limits (the scale may be lowered, or it is too
 * big); SVG has no canvas limit. Null when there is nothing to export.
 */
export function outputSize(
  elements: readonly CanvasElement[],
  options: ExportOptions,
  measure: MeasureText,
): OutputSize | null {
  const bounds = getExportBounds(elements, options.padding, measure);
  if (!bounds) return null;
  if (options.format === "svg") return { ...exportPixelSize(bounds, 1), scale: 1 };
  return fitExportScale(bounds, options.scale);
}

/** The options the preview depends on: it is the SVG at 1x, so format and scale do not count. */
export function previewKey(options: ExportOptions): string {
  return `${options.background ? "bg" : "transparent"}|${options.padding}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
