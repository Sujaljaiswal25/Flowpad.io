import { IMAGE_SRC_TARGET_LENGTH, checkImageDataUri, imageTypeFromBytes } from "@repo/common";
import { CANVAS_BACKGROUND } from "@/shared/theme";
import {
  MAX_IMAGE_FILE_BYTES,
  MAX_IMAGE_PIXELS,
  MAX_IMAGE_SIDE,
  encodeAttempts,
  fitWithin,
  keepOriginal,
} from "./encode-plan";
import type { EncodeAttempt } from "./encode-plan";

// Reading an image file for insert (PRD ED-3, LLD 3.1): check it, decode it with its EXIF
// orientation applied, and keep or re-encode it so its data URI fits IMAGE_SRC_TARGET_LENGTH.
// Browser only (createImageBitmap, canvas); the codec is injected so tests run in Node.

export const IMAGE_ERRORS = {
  unsupported: "Only PNG, JPEG, WebP and GIF images can be inserted.",
  fileTooLarge: `This image file is too large (${MAX_IMAGE_FILE_BYTES / 1024 / 1024} MB max).`,
  tooManyPixels: `This image is too large (${MAX_IMAGE_PIXELS / 1_000_000} megapixels max).`,
  unreadable: "This image could not be read. The file may be damaged.",
  cannotFit: "This image could not be made small enough to insert.",
} as const;

export interface DecodedImage {
  readonly width: number;
  readonly height: number;
  close(): void;
}

export interface ImageCodec<T extends DecodedImage = DecodedImage> {
  /** Decodes with the EXIF orientation applied; rejects for data that is not an image. */
  decode(file: Blob): Promise<T>;
  /** A data URI; a browser that cannot encode `attempt.type` returns another type (PNG). */
  encode(image: T, width: number, height: number, attempt: EncodeAttempt): string;
  /** Frees canvases after the last encode. */
  release?(): void;
}

export interface LoadedImage {
  src: string;
  /** Natural size of the stored image (oriented). */
  width: number;
  height: number;
}

export type LoadImageResult = { ok: true; image: LoadedImage } | { ok: false; error: string };

const fail = (error: string): LoadImageResult => ({ ok: false, error });

/** Enough bytes for every signature (WebP: 12). */
const SIGNATURE_BYTES = 16;

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * The image as a data URI of at most IMAGE_SRC_TARGET_LENGTH characters, or a friendly
 * error. The type comes from the file's signature, not its name or MIME type. Over
 * MAX_IMAGE_FILE_BYTES is refused before decoding, over MAX_IMAGE_PIXELS before drawing.
 */
export async function loadImageFile(
  file: Blob,
  codec: ImageCodec = createBrowserCodec(),
): Promise<LoadImageResult> {
  if (file.size > MAX_IMAGE_FILE_BYTES) return fail(IMAGE_ERRORS.fileTooLarge);
  const head = new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer());
  const type = imageTypeFromBytes(head);
  if (!type) return fail(IMAGE_ERRORS.unsupported);

  let image: DecodedImage;
  try {
    image = await codec.decode(file);
  } catch {
    return fail(IMAGE_ERRORS.unreadable);
  }
  try {
    const { width, height } = image;
    if (!(width > 0 && height > 0)) return fail(IMAGE_ERRORS.unreadable);
    if (width * height > MAX_IMAGE_PIXELS) return fail(IMAGE_ERRORS.tooManyPixels);

    if (keepOriginal(type, file.size, width, height)) {
      const src = `data:${type};base64,${toBase64(new Uint8Array(await file.arrayBuffer()))}`;
      if (checkImageDataUri(src).ok) return { ok: true, image: { src, width, height } };
    }

    const base = fitWithin(width, height, MAX_IMAGE_SIDE);
    let webpSupported = true;
    for (const attempt of encodeAttempts(type)) {
      if (attempt.type === "image/webp" && !webpSupported) continue;
      const w = Math.max(1, Math.round(base.width * attempt.scale));
      const h = Math.max(1, Math.round(base.height * attempt.scale));
      const src = codec.encode(image, w, h, attempt);
      if (!src.startsWith(`data:${attempt.type};base64,`)) {
        // toDataURL falls back to PNG for a type it cannot encode (WebP in older Safari).
        if (attempt.type === "image/webp") webpSupported = false;
        continue;
      }
      if (src.length <= IMAGE_SRC_TARGET_LENGTH && checkImageDataUri(src).ok) {
        return { ok: true, image: { src, width: w, height: h } };
      }
    }
    return fail(IMAGE_ERRORS.cannotFit);
  } finally {
    image.close();
    codec.release?.();
  }
}

/** createImageBitmap (EXIF orientation applied) and one reused canvas for every attempt. */
export function createBrowserCodec(): ImageCodec<ImageBitmap> {
  let canvas: HTMLCanvasElement | null = null;
  /** What the canvas currently holds, so quality steps do not redraw. */
  let drawn: string | null = null;
  return {
    decode: (file) => createImageBitmap(file, { imageOrientation: "from-image" }),
    encode(image, width, height, attempt) {
      // JPEG has no alpha: draw on white, or transparent areas turn black.
      const flatten = attempt.type === "image/jpeg";
      const key = `${width}x${height}:${flatten}`;
      canvas ??= document.createElement("canvas");
      if (drawn !== key) {
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return "";
        context.imageSmoothingQuality = "high";
        if (flatten) {
          context.fillStyle = CANVAS_BACKGROUND;
          context.fillRect(0, 0, width, height);
        }
        context.drawImage(image, 0, 0, width, height);
        drawn = key;
      }
      return canvas.toDataURL(attempt.type, attempt.quality);
    },
    release() {
      if (canvas) canvas.width = canvas.height = 0;
      canvas = null;
      drawn = null;
    },
  };
}
