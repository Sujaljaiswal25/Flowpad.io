import { describe, expect, it } from "vitest";
import { MAX_CANVAS_PIXELS, MAX_CANVAS_SIDE, fitExportScale, fitToMaxSide } from "./limits";

const box = (width: number, height: number) => ({ minX: 0, minY: 0, maxX: width, maxY: height });

describe("fitExportScale", () => {
  it("keeps the requested scale when it fits", () => {
    expect(fitExportScale(box(1000, 800), 3)).toEqual({ scale: 3, width: 3000, height: 2400 });
  });

  it("lowers the scale when a side would pass the side limit", () => {
    // 6,000 px at 3x is 18,000 > 16,384; at 2x it is 12,000.
    expect(fitExportScale(box(6000, 100), 3)).toEqual({ scale: 2, width: 12000, height: 200 });
    expect(fitExportScale(box(100, 6000), 3)).toEqual({ scale: 2, width: 200, height: 12000 });
  });

  it("lowers the scale when the total pixels would pass the area limit", () => {
    // 5,000 x 5,000 at 2x = 100 M pixels > 50 M; at 1x = 25 M.
    expect(fitExportScale(box(5000, 5000), 2)).toEqual({ scale: 1, width: 5000, height: 5000 });
  });

  it("uses the rounded-up pixel size (the same as exportPixelSize)", () => {
    // 8,192.2 rounds up to 8,193: 16,386 px at 2x is over the side limit.
    expect(fitExportScale(box(8192.2, 10), 2)).toMatchObject({ scale: 1 });
    expect(fitExportScale(box(8192, 10), 2)).toMatchObject({ scale: 2 });
  });

  it("returns a clear error when even 1x is too big", () => {
    const side = fitExportScale(box(MAX_CANVAS_SIDE + 1, 10), 1);
    expect(side).toEqual({ error: expect.stringMatching(/too large.*16,385 × 10 px/i) });
    const area = fitExportScale(box(8000, 8000), 3);
    expect(area).toEqual({ error: expect.stringMatching(/too large.*8,000 × 8,000 px/i) });
    expect(8000 * 8000).toBeGreaterThan(MAX_CANVAS_PIXELS);
  });

  it("allows exactly the limits", () => {
    expect(fitExportScale(box(MAX_CANVAS_SIDE, 1), 1)).toMatchObject({ scale: 1 });
    expect(fitExportScale(box(5000, MAX_CANVAS_PIXELS / 5000), 1)).toMatchObject({ scale: 1 });
  });
});

describe("fitToMaxSide", () => {
  it("scales the longer side down to the max side, keeping the aspect ratio", () => {
    expect(fitToMaxSide(1600, 800, 320)).toEqual({ scale: 0.2, width: 320, height: 160 });
    expect(fitToMaxSide(500, 1000, 320)).toEqual({ scale: 0.32, width: 160, height: 320 });
    expect(fitToMaxSide(640, 640, 320)).toEqual({ scale: 0.5, width: 320, height: 320 });
  });

  it("never scales up a small scene", () => {
    expect(fitToMaxSide(100, 40, 320)).toEqual({ scale: 1, width: 100, height: 40 });
    expect(fitToMaxSide(320, 10, 320)).toEqual({ scale: 1, width: 320, height: 10 });
  });

  it("keeps at least 1 px on each side and handles empty or invalid sizes", () => {
    expect(fitToMaxSide(100_000, 10, 320)).toEqual({ scale: 0.0032, width: 320, height: 1 });
    expect(fitToMaxSide(0, 0, 320)).toEqual({ scale: 1, width: 1, height: 1 });
    expect(fitToMaxSide(Number.NaN, 50, 320)).toEqual({ scale: 1, width: 1, height: 50 });
  });
});
