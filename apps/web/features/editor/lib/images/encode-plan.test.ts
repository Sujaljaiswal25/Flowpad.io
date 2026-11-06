import { IMAGE_SRC_TARGET_LENGTH } from "@repo/common";
import { describe, expect, it } from "vitest";
import {
  MAX_IMAGE_SIDE,
  dataUriLength,
  encodeAttempts,
  fitWithin,
  keepOriginal,
} from "./encode-plan";

describe("dataUriLength", () => {
  it("is the prefix plus padded base64", () => {
    expect(dataUriLength("image/png", 0)).toBe("data:image/png;base64,".length);
    expect(dataUriLength("image/png", 1)).toBe(22 + 4);
    expect(dataUriLength("image/png", 3)).toBe(22 + 4);
    expect(dataUriLength("image/png", 4)).toBe(22 + 8);
  });
});

describe("fitWithin", () => {
  it("scales the longer side down to the max, keeping the ratio", () => {
    expect(fitWithin(4096, 1024, 2048)).toEqual({ width: 2048, height: 512 });
    expect(fitWithin(1000, 3000, 1500)).toEqual({ width: 500, height: 1500 });
  });

  it("never enlarges and never returns zero", () => {
    expect(fitWithin(10, 5, 2048)).toEqual({ width: 10, height: 5 });
    expect(fitWithin(10_000, 1, 100)).toEqual({ width: 100, height: 1 });
  });
});

describe("keepOriginal", () => {
  const fits = Math.floor(((IMAGE_SRC_TARGET_LENGTH - 30) * 3) / 4);

  it("keeps PNG and WebP that already fit", () => {
    expect(keepOriginal("image/png", fits, 800, 600)).toBe(true);
    expect(keepOriginal("image/webp", fits, 800, 600)).toBe(true);
  });

  it("re-encodes files over the target", () => {
    expect(keepOriginal("image/png", fits + 1000, 800, 600)).toBe(false);
  });

  it("always redraws JPEG (EXIF orientation) and GIF (first frame only)", () => {
    expect(keepOriginal("image/jpeg", 1000, 100, 100)).toBe(false);
    expect(keepOriginal("image/gif", 1000, 100, 100)).toBe(false);
  });

  it("downscales images over the max side even when the file is small", () => {
    expect(keepOriginal("image/png", 1000, MAX_IMAGE_SIDE + 1, 10)).toBe(false);
    expect(keepOriginal("image/png", 1000, MAX_IMAGE_SIDE, 10)).toBe(true);
  });
});

describe("encodeAttempts", () => {
  it("tries PNG first for PNG and GIF sources, then WebP, then JPEG, at each size", () => {
    const attempts = encodeAttempts("image/png");
    expect(attempts.slice(0, 6).map((a) => a.type)).toEqual([
      "image/png",
      "image/webp",
      "image/webp",
      "image/webp",
      "image/jpeg",
      "image/jpeg",
    ]);
    expect(attempts.every((a, i) => i === 0 || a.scale <= attempts[i - 1]!.scale)).toBe(true);
    expect(encodeAttempts("image/gif")[0]?.type).toBe("image/png");
  });

  it("never tries PNG for photos", () => {
    expect(encodeAttempts("image/jpeg").some((a) => a.type === "image/png")).toBe(false);
    expect(encodeAttempts("image/webp").some((a) => a.type === "image/png")).toBe(false);
  });

  it("ends at a quarter of the size", () => {
    expect(encodeAttempts("image/jpeg").at(-1)).toEqual({
      scale: 0.25,
      type: "image/jpeg",
      quality: 0.7,
    });
  });
});
