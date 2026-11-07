import { THUMBNAIL_MAX_LENGTH } from "@repo/common";
import { describe, expect, it } from "vitest";
import { checkThumbnailDataUrl } from "../../../../src/features/canvases/thumbnail.js";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff, 0xe0];

const b64 = (bytes: number[], extra = 32) =>
  Buffer.concat([Buffer.from(bytes), Buffer.alloc(extra, 7)]).toString("base64");

const png = `data:image/png;base64,${b64(PNG_SIGNATURE)}`;
const jpeg = `data:image/jpeg;base64,${b64(JPEG_SIGNATURE)}`;

describe("checkThumbnailDataUrl", () => {
  it("accepts a PNG and a JPEG data URL", () => {
    expect(checkThumbnailDataUrl(png)).toEqual({ ok: true });
    expect(checkThumbnailDataUrl(jpeg)).toEqual({ ok: true });
  });

  it("rejects other types and prefixes", () => {
    for (const dataUrl of [
      `data:image/svg+xml;base64,${b64(PNG_SIGNATURE)}`,
      `data:image/gif;base64,${b64(PNG_SIGNATURE)}`,
      `data:image/png,${b64(PNG_SIGNATURE)}`,
      `DATA:image/png;base64,${b64(PNG_SIGNATURE)}`,
      `https://example.com/a.png`,
      ` ${png}`,
      "",
    ]) {
      expect(checkThumbnailDataUrl(dataUrl).ok, dataUrl.slice(0, 30)).toBe(false);
    }
  });

  it("rejects extra parameters such as charset", () => {
    const payload = b64(PNG_SIGNATURE);
    for (const dataUrl of [
      `data:image/png;charset=utf-8;base64,${payload}`,
      `data:image/png;name=a.png;base64,${payload}`,
      `data:image/jpeg;foo;base64,${b64(JPEG_SIGNATURE)}`,
    ]) {
      expect(checkThumbnailDataUrl(dataUrl).ok, dataUrl.slice(0, 40)).toBe(false);
    }
  });

  it("rejects a data URL over 100 KB in total", () => {
    const prefix = "data:image/png;base64,";
    // The longest valid payload: a multiple of 4 characters that still fits.
    const payloadLength = Math.floor((THUMBNAIL_MAX_LENGTH - prefix.length) / 4) * 4;
    const bytes = (payloadLength / 4) * 3 - PNG_SIGNATURE.length;
    const largest = `${prefix}${b64(PNG_SIGNATURE, bytes)}`;
    expect(largest.length).toBeLessThanOrEqual(THUMBNAIL_MAX_LENGTH);
    expect(checkThumbnailDataUrl(largest)).toEqual({ ok: true });
    const over = `${largest}AAAA`;
    expect(over.length).toBeGreaterThan(THUMBNAIL_MAX_LENGTH);
    expect(checkThumbnailDataUrl(over)).toEqual({
      ok: false,
      message: "The thumbnail is too large (100 KB max).",
    });
  });

  it("rejects bytes that do not match the stated type, and broken base64", () => {
    expect(checkThumbnailDataUrl(`data:image/jpeg;base64,${b64(PNG_SIGNATURE)}`).ok).toBe(false);
    expect(checkThumbnailDataUrl(`data:image/png;base64,${b64(JPEG_SIGNATURE)}`).ok).toBe(false);
    expect(checkThumbnailDataUrl(`data:image/png;base64,${b64([1, 2, 3, 4, 5, 6, 7, 8])}`).ok).toBe(
      false,
    );
    expect(checkThumbnailDataUrl("data:image/png;base64,iVBORw0KGgo=====").ok).toBe(false);
    expect(checkThumbnailDataUrl("data:image/png;base64,iVBO Rw0KGgo").ok).toBe(false);
    expect(checkThumbnailDataUrl("data:image/png;base64,").ok).toBe(false);
  });

  it("never quotes the submitted value in its message", () => {
    const result = checkThumbnailDataUrl("data:image/png;base64,c2VjcmV0LXZhbHVl");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).not.toContain("c2VjcmV0");
  });
});
