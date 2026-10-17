import { createElement, fakeMeasure } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { afterEach, describe, expect, it } from "vitest";
import {
  DEFAULT_EXPORT_OPTIONS,
  PADDING_PRESETS,
  PREVIEW_MAX_ELEMENTS,
  effectiveOptions,
  forgetOptions,
  formatBytes,
  outputSize,
  previewKey,
  recallOptions,
  rememberOptions,
} from "./export-options";
import type { ExportOptions } from "./export-options";

const rect = (x: number, width: number) =>
  createElement({ type: "rectangle", x, y: 0, width, height: 50, strokeWidth: 2 }) as CanvasElement;

const options = (patch: Partial<ExportOptions> = {}): ExportOptions => ({
  ...DEFAULT_EXPORT_OPTIONS,
  ...patch,
});

afterEach(() => forgetOptions());

describe("session memory", () => {
  it("starts from the defaults, selection only off", () => {
    expect(recallOptions()).toEqual(DEFAULT_EXPORT_OPTIONS);
    expect(DEFAULT_EXPORT_OPTIONS).toMatchObject({
      format: "png",
      scale: 2,
      background: true,
      padding: 16,
      selectionOnly: false,
    });
    expect(PADDING_PRESETS).toContain(DEFAULT_EXPORT_OPTIONS.padding);
  });

  it("remembers format, scale, background and padding, never selection only", () => {
    rememberOptions(
      options({ format: "svg", scale: 3, background: false, padding: 32, selectionOnly: true }),
    );
    expect(recallOptions()).toEqual({
      format: "svg",
      scale: 3,
      background: false,
      padding: 32,
      selectionOnly: false,
    });
  });

  it("returns a copy, so editing it does not change what is remembered", () => {
    const recalled = recallOptions();
    recalled.padding = 0;
    expect(recallOptions().padding).toBe(16);
  });
});

describe("effectiveOptions", () => {
  it("turns selection only off without a selection", () => {
    expect(effectiveOptions(options({ selectionOnly: true }), false).selectionOnly).toBe(false);
    expect(effectiveOptions(options({ selectionOnly: true }), true).selectionOnly).toBe(true);
  });

  it("uses scale 1 for SVG (vector), the chosen scale for PNG", () => {
    expect(effectiveOptions(options({ format: "svg", scale: 3 }), false).scale).toBe(1);
    expect(effectiveOptions(options({ format: "png", scale: 3 }), false).scale).toBe(3);
  });
});

describe("outputSize", () => {
  // 100 x 50, stroke 2: render bounds 102 x 52.
  const scene = [rect(0, 100)];

  it("is the rounded-up bounds plus padding, times the scale", () => {
    expect(outputSize(scene, options({ padding: 16, scale: 2 }), fakeMeasure)).toEqual({
      width: (102 + 32) * 2,
      height: (52 + 32) * 2,
      scale: 2,
    });
    expect(outputSize(scene, options({ padding: 0, scale: 1 }), fakeMeasure)).toMatchObject({
      width: 102,
      height: 52,
    });
  });

  it("SVG is always 1x", () => {
    expect(
      outputSize(scene, options({ format: "svg", scale: 3, padding: 0 }), fakeMeasure),
    ).toEqual({ width: 102, height: 52, scale: 1 });
  });

  it("reports a PNG scale that will be lowered, and the error when even 1x is too big", () => {
    expect(
      outputSize([rect(0, 6000)], options({ scale: 3, padding: 0 }), fakeMeasure),
    ).toMatchObject({
      scale: 2,
    });
    expect(outputSize([rect(0, 20000)], options({ scale: 1 }), fakeMeasure)).toEqual({
      error: expect.stringMatching(/too large/),
    });
    // SVG has no canvas limit.
    expect(
      outputSize([rect(0, 20000)], options({ format: "svg", padding: 0 }), fakeMeasure),
    ).toMatchObject({
      width: 20002,
    });
  });

  it("is null for nothing to export", () => {
    expect(outputSize([], options(), fakeMeasure)).toBeNull();
  });
});

describe("previewKey", () => {
  it("changes with background and padding, not with format or scale", () => {
    const base = previewKey(options());
    expect(previewKey(options({ scale: 3 }))).toBe(base);
    expect(previewKey(options({ format: "svg" }))).toBe(base);
    expect(previewKey(options({ background: false }))).not.toBe(base);
    expect(previewKey(options({ padding: 0 }))).not.toBe(base);
  });

  it("the preview limit is a few thousand elements", () => {
    expect(PREVIEW_MAX_ELEMENTS).toBeGreaterThanOrEqual(1000);
    expect(PREVIEW_MAX_ELEMENTS).toBeLessThanOrEqual(5000);
  });
});

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [999, "999 B"],
    [1024, "1.0 KB"],
    [12_640, "12.3 KB"],
    [5 * 1024 * 1024, "5.0 MB"],
  ])("%d -> %s", (bytes, text) => {
    expect(formatBytes(bytes)).toBe(text);
  });
});
