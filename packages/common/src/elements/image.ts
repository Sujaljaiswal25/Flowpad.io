import type { Point } from "../geometry/viewport.js";
import type { CanvasElement } from "./element.js";
// element.ts imports this module for the schema check; ELEMENT_LIMITS is only read at call
// time, so the cycle is safe.
import { ELEMENT_LIMITS } from "./element.js";

// Image elements (PRD ED-3, LLD 3.1). An image's `src` is a base64 data URI of a PNG, JPEG,
// WebP or GIF; the prefix must match the file signature. Pure: no DOM, no Buffer, no atob.

export const IMAGE_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type ImageMimeType = (typeof IMAGE_MIME_TYPES)[number];

/** Insert re-encodes images until their src is at most this long (the schema allows more). */
export const IMAGE_SRC_TARGET_LENGTH = 300_000;
/**
 * Live images per canvas: signed-in canvases. 20 images take 6.0 MB at the insert target and
 * 10.0 MB at the schema maximum, under the 20 MB canvas cap and the 10 MB scene file (LLD 8.10).
 */
export const MAX_IMAGES_PER_CANVAS = 20;
/** Live images on a guest canvas (localStorage holds about 5 MB). */
export const MAX_IMAGES_PER_GUEST_CANVAS = 5;
/** An inserted image is never larger than this (scene units, longer side). */
export const IMAGE_MAX_DISPLAY_SIZE = 800;
/** Base64 characters decoded for the signature: 18 bytes, enough for all (WebP: 12). */
const IMAGE_HEAD_CHARS = 24;

const PREFIX = /^data:image\/(png|jpeg|webp|gif);base64,/;
const BASE64_BODY = /^[A-Za-z0-9+/]*={0,2}$/;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

const ascii = (text: string) => [...text].map((ch) => ch.charCodeAt(0));
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const GIF87 = ascii("GIF87a");
const GIF89 = ascii("GIF89a");
const RIFF = ascii("RIFF");
const WEBP = ascii("WEBP");

function startsWith(bytes: Uint8Array, signature: readonly number[], at = 0): boolean {
  if (bytes.length < at + signature.length) return false;
  return signature.every((byte, i) => bytes[at + i] === byte);
}

/** The image type from the first bytes of a file (its signature), or null. */
export function imageTypeFromBytes(bytes: Uint8Array): ImageMimeType | null {
  if (startsWith(bytes, PNG)) return "image/png";
  if (startsWith(bytes, JPEG)) return "image/jpeg";
  if (startsWith(bytes, GIF87) || startsWith(bytes, GIF89)) return "image/gif";
  if (startsWith(bytes, RIFF) && startsWith(bytes, WEBP, 8)) return "image/webp";
  return null;
}

/** Decodes the whole base64 quads (padding already cut off); null on any other character. */
function decodeHead(chars: string): Uint8Array | null {
  const usable = chars.length - (chars.length % 4);
  const out = new Uint8Array((usable / 4) * 3);
  for (let i = 0, o = 0; i < usable; i += 4) {
    let n = 0;
    for (let j = 0; j < 4; j++) {
      const value = ALPHABET.indexOf(chars[i + j] ?? "");
      if (value < 0) return null;
      n = (n << 6) | value;
    }
    out[o++] = (n >> 16) & 255;
    out[o++] = (n >> 8) & 255;
    out[o++] = n & 255;
  }
  return out;
}

/** The declared type if the prefix is allowed and the first bytes match it, else null. */
function headType(src: string): { mimeType: ImageMimeType; payloadStart: number } | null {
  const match = PREFIX.exec(src);
  if (!match) return null;
  const mimeType = `image/${match[1]}` as ImageMimeType;
  const payloadStart = match[0].length;
  // A short payload may end in padding inside the head; decode only what comes before it.
  const chars = src.slice(payloadStart, payloadStart + IMAGE_HEAD_CHARS).split("=")[0] ?? "";
  const head = decodeHead(chars);
  if (!head || imageTypeFromBytes(head) !== mimeType) return null;
  return { mimeType, payloadStart };
}

export type ImageSrcCheck =
  { ok: true; mimeType: ImageMimeType } | { ok: false; error: "tooLarge" | "invalid" };

/**
 * The one check of an image `src`, run by the element schema (so on every WS message, stored
 * element, import and paste) and again before an image is inserted, decoded or serialized:
 * the length limit, an allowed prefix, a matching signature, and strict base64 for the whole
 * payload (whole quads, padding only at the end). Linear in the length; never decodes more
 * than the first IMAGE_HEAD_CHARS characters.
 */
export function checkImageDataUri(src: string): ImageSrcCheck {
  if (src.length > ELEMENT_LIMITS.maxImageSrcLength) return { ok: false, error: "tooLarge" };
  const head = headType(src);
  if (!head) return { ok: false, error: "invalid" };
  const payload = src.slice(head.payloadStart);
  if (payload.length % 4 !== 0 || !BASE64_BODY.test(payload)) {
    return { ok: false, error: "invalid" };
  }
  return { ok: true, mimeType: head.mimeType };
}

type Size = { width: number; height: number };
export type ImageBox = { x: number; y: number; width: number; height: number };

const positive = (n: number) => Number.isFinite(n) && n > 0;

/**
 * The box for an image of `natural` size centered on `center`: scaled down (never up) so
 * the longer side is at most `maxSize`, keeping the aspect ratio. Null for a size that is
 * not positive and finite.
 */
export function placeImage(natural: Size, center: Point, maxSize: number): ImageBox | null {
  if (!positive(natural.width) || !positive(natural.height) || !positive(maxSize)) return null;
  const scale = Math.min(1, maxSize / natural.width, maxSize / natural.height);
  const width = natural.width * scale;
  const height = natural.height * scale;
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

/** Several images: image i is centered `i * step` right of and below `center`. */
export function placeImages(
  naturals: readonly Size[],
  center: Point,
  { maxSize, step }: { maxSize: number; step: number },
): (ImageBox | null)[] {
  return naturals.map((natural, i) =>
    placeImage(natural, { x: center.x + i * step, y: center.y + i * step }, maxSize),
  );
}

/** Images that are not tombstones. */
export function liveImageCount(elements: Iterable<CanvasElement>): number {
  let count = 0;
  for (const element of elements) if (element.type === "image" && !element.isDeleted) count++;
  return count;
}

/**
 * Whether adding `incoming` to `existing` would put more than `cap` live images on the canvas.
 * Elements without images are never refused, even on a canvas already over the cap.
 */
export function exceedsImageCap(
  existing: Iterable<CanvasElement>,
  incoming: Iterable<CanvasElement>,
  cap: number,
): boolean {
  const added = liveImageCount(incoming);
  return added > 0 && liveImageCount(existing) + added > cap;
}

/** How many more images fit under `cap` (never negative). */
export function imageSlotsLeft(elements: Iterable<CanvasElement>, cap: number): number {
  return Math.max(0, cap - liveImageCount(elements));
}
