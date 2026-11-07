import { IMAGE_SRC_TARGET_LENGTH, checkImageDataUri } from "@repo/common";
import { describe, expect, it, vi } from "vitest";
import { MAX_IMAGE_FILE_BYTES, MAX_IMAGE_SIDE } from "./encode-plan";
import type { EncodeAttempt } from "./encode-plan";
import { IMAGE_ERRORS, loadImageFile } from "./load-image";
import type { ImageCodec } from "./load-image";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const GIF = [..."GIF89a"].map((c) => c.charCodeAt(0));
const SIGNATURE: Record<string, number[]> = {
  "image/png": PNG,
  "image/jpeg": JPEG,
  "image/webp": [..."RIFF\0\0\0\0WEBP"].map((c) => c.charCodeAt(0)),
};

const file = (signature: number[], extra = 64) =>
  new Blob([Uint8Array.from([...signature, ...new Array<number>(extra).fill(7)])]);

/** A valid data URI of `type` that is exactly about `length` characters long. */
function dataUri(type: string, length: number): string {
  const prefix = `data:${type};base64,`;
  // 12 bytes: whole base64 quads, so no padding sits before the filler.
  const bytes = [...(SIGNATURE[type] ?? []), ...new Array<number>(12).fill(0)].slice(0, 12);
  const head = btoa(String.fromCharCode(...bytes));
  const fill = Math.max(0, Math.floor((length - prefix.length - head.length) / 4) * 4);
  return prefix + head + "A".repeat(fill);
}

/** A codec whose encode returns `sizeFor(attempt, w, h)` characters of a valid data URI. */
function fakeCodec(
  natural: { width: number; height: number },
  sizeFor: (attempt: EncodeAttempt, width: number, height: number) => number,
  options: { webp?: boolean; decodeFails?: boolean } = {},
) {
  const close = vi.fn();
  const calls: { attempt: EncodeAttempt; width: number; height: number }[] = [];
  const codec: ImageCodec = {
    decode: () =>
      options.decodeFails
        ? Promise.reject(new Error("bad"))
        : Promise.resolve({ ...natural, close }),
    encode: (_image, width, height, attempt) => {
      calls.push({ attempt, width, height });
      const type =
        attempt.type === "image/webp" && options.webp === false ? "image/png" : attempt.type;
      return dataUri(type, sizeFor(attempt, width, height));
    },
    release: vi.fn(),
  };
  return { codec, close, calls };
}

describe("loadImageFile", () => {
  it("keeps a small PNG as it is, with the decoded size", async () => {
    const { codec, close, calls } = fakeCodec({ width: 40, height: 30 }, () => 0);
    const result = await loadImageFile(file(PNG), codec);
    if (!result.ok) throw new Error(result.error);
    expect(result.image.width).toBe(40);
    expect(result.image.src.startsWith("data:image/png;base64,iVBORw0KGgo")).toBe(true);
    expect(checkImageDataUri(result.image.src).ok).toBe(true);
    expect(calls).toHaveLength(0);
    expect(close).toHaveBeenCalledOnce();
  });

  it("uses the signature, not the declared MIME type", async () => {
    const { codec } = fakeCodec({ width: 10, height: 10 }, () => 0);
    const renamed = new Blob([Uint8Array.from([...PNG, 1, 2, 3])], { type: "image/jpeg" });
    const result = await loadImageFile(renamed, codec);
    expect(result.ok && result.image.src.startsWith("data:image/png")).toBe(true);
  });

  it("re-encodes JPEG and GIF even when small", async () => {
    for (const signature of [JPEG, GIF]) {
      const { codec, calls } = fakeCodec({ width: 100, height: 50 }, () => 1000);
      const result = await loadImageFile(file(signature), codec);
      expect(result.ok).toBe(true);
      expect(calls.length).toBeGreaterThan(0);
    }
  });

  it("steps quality and size down until the src fits the target", async () => {
    const { codec, calls } = fakeCodec({ width: 4000, height: 2000 }, (attempt, w) =>
      attempt.type === "image/jpeg" && w <= 1024 ? IMAGE_SRC_TARGET_LENGTH - 10 : 1_000_000,
    );
    const result = await loadImageFile(file(JPEG), codec);
    if (!result.ok) throw new Error(result.error);
    expect(result.image.src.length).toBeLessThanOrEqual(IMAGE_SRC_TARGET_LENGTH);
    expect(result.image.width).toBe(1024);
    expect(result.image.height).toBe(512);
    expect(calls[0]).toMatchObject({ width: MAX_IMAGE_SIDE, height: 1024 });
  });

  it("stops trying WebP once the browser cannot encode it", async () => {
    const { codec, calls } = fakeCodec(
      { width: 100, height: 100 },
      (attempt) => (attempt.type === "image/jpeg" ? 100 : 1_000_000),
      { webp: false },
    );
    const result = await loadImageFile(file(JPEG), codec);
    expect(result.ok && result.image.src.startsWith("data:image/jpeg")).toBe(true);
    expect(calls.filter((c) => c.attempt.type === "image/webp")).toHaveLength(1);
  });

  it("gives up with a friendly error when nothing fits", async () => {
    const { codec, close } = fakeCodec({ width: 100, height: 100 }, () => 1_000_000);
    expect(await loadImageFile(file(JPEG), codec)).toEqual({
      ok: false,
      error: IMAGE_ERRORS.cannotFit,
    });
    expect(close).toHaveBeenCalledOnce();
  });

  it("refuses other files, big files and huge images", async () => {
    const { codec, close } = fakeCodec({ width: 10_000, height: 6000 }, () => 100);
    const svg = new Blob(["<svg xmlns='http://www.w3.org/2000/svg'/>"], { type: "image/svg+xml" });
    expect(await loadImageFile(svg, codec)).toEqual({ ok: false, error: IMAGE_ERRORS.unsupported });
    const big = { size: MAX_IMAGE_FILE_BYTES + 1 } as Blob;
    expect(await loadImageFile(big, codec)).toEqual({
      ok: false,
      error: IMAGE_ERRORS.fileTooLarge,
    });
    expect(await loadImageFile(file(PNG), codec)).toEqual({
      ok: false,
      error: IMAGE_ERRORS.tooManyPixels,
    });
    expect(close).toHaveBeenCalledOnce(); // decoded, measured, closed, never drawn
  });

  it("reports a file that does not decode", async () => {
    const { codec } = fakeCodec({ width: 1, height: 1 }, () => 1, { decodeFails: true });
    expect(await loadImageFile(file(PNG), codec)).toEqual({
      ok: false,
      error: IMAGE_ERRORS.unreadable,
    });
  });
});
