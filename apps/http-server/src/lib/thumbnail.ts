import { THUMBNAIL_MAX_LENGTH } from "@repo/common";

// Thumbnail data URLs (LLD 5.3). Only PNG or JPEG, base64, no other parameters, and the
// decoded bytes must start with that format's signature. Rendered later as <img src>, so
// nothing else (SVG with script, HTML) may ever be stored.

/** Exactly `data:image/png;base64,` or `data:image/jpeg;base64,`, then strict base64. */
const DATA_URL =
  /^data:image\/(png|jpeg);base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/;

const SIGNATURES = {
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpeg: [0xff, 0xd8, 0xff],
} as const;

export type ThumbnailCheck = { ok: true } | { ok: false; message: string };

const fail = (message: string): ThumbnailCheck => ({ ok: false, message });

/** Messages never quote the submitted value. */
export function checkThumbnailDataUrl(dataUrl: string): ThumbnailCheck {
  if (dataUrl.length > THUMBNAIL_MAX_LENGTH) {
    return fail("The thumbnail is too large (100 KB max).");
  }
  const match = DATA_URL.exec(dataUrl);
  const type = match?.[1] as keyof typeof SIGNATURES | undefined;
  const payload = match?.[2];
  if (!type || !payload) return fail("The thumbnail must be a PNG or JPEG base64 data URL.");
  // Enough characters for the longest signature (8 bytes).
  const head = Buffer.from(payload.slice(0, 12), "base64");
  const signature = SIGNATURES[type];
  if (head.length < signature.length || signature.some((byte, i) => head[i] !== byte)) {
    return fail("The thumbnail is not a valid PNG or JPEG image.");
  }
  return { ok: true };
}
