import { IMAGE_SRC_TARGET_LENGTH } from "@repo/common";
import type { ImageMimeType } from "@repo/common";

// How an inserted image is made to fit IMAGE_SRC_TARGET_LENGTH (pure, LLD 3.1).

/** Files larger than this are refused before they are decoded. */
export const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024;
/** Decoded images over this many pixels are refused before they are drawn. */
export const MAX_IMAGE_PIXELS = 50_000_000;
/** The longer side of a stored image (re-encoded images start here and step down). */
export const MAX_IMAGE_SIDE = 2048;
/** Size steps tried, as a fraction of the size capped at MAX_IMAGE_SIDE. */
const SCALES = [1, 0.75, 0.5, 0.35, 0.25] as const;

export type EncodeType = "image/png" | "image/webp" | "image/jpeg";

export interface EncodeAttempt {
  scale: number;
  type: EncodeType;
  /** 0..1 for WebP and JPEG; ignored for PNG. */
  quality?: number;
}

/** Length of a base64 data URI for `bytes` of `mimeType`. */
export function dataUriLength(mimeType: string, bytes: number): number {
  return `data:${mimeType};base64,`.length + 4 * Math.ceil(bytes / 3);
}

/** `width` x `height` scaled down (never up) so the longer side is at most `maxSide`. */
export function fitWithin(
  width: number,
  height: number,
  maxSide: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * The file's own bytes are kept only for PNG and WebP that already fit: JPEG is always
 * redrawn so its EXIF orientation is applied, and GIF so an animated GIF keeps only its
 * first frame (what Konva draws). Images over MAX_IMAGE_SIDE are always downscaled.
 */
export function keepOriginal(
  type: ImageMimeType,
  fileBytes: number,
  width: number,
  height: number,
): boolean {
  if (type !== "image/png" && type !== "image/webp") return false;
  if (Math.max(width, height) > MAX_IMAGE_SIDE) return false;
  return dataUriLength(type, fileBytes) <= IMAGE_SRC_TARGET_LENGTH;
}

/**
 * Encodings to try, in order, until one fits: per size step, lossless PNG first for PNG and
 * GIF sources (screenshots, line art), then WebP (keeps transparency), then JPEG (drawn on
 * white, so transparent areas do not turn black).
 */
export function encodeAttempts(source: ImageMimeType): EncodeAttempt[] {
  const attempts: EncodeAttempt[] = [];
  const lossless = source === "image/png" || source === "image/gif";
  for (const scale of SCALES) {
    if (lossless) attempts.push({ scale, type: "image/png" });
    for (const quality of [0.9, 0.8, 0.7]) attempts.push({ scale, type: "image/webp", quality });
    for (const quality of [0.85, 0.7]) attempts.push({ scale, type: "image/jpeg", quality });
  }
  return attempts;
}
