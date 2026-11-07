import { z } from "zod";
import { canvasElementSchema } from "../elements/element.js";
import type { CanvasElement } from "../elements/element.js";
import { checkImageDataUri } from "../elements/image.js";

// JSON scene files (PRD EXP-2, EXP-3; LLD 9). Imported files are untrusted: size limit,
// envelope check, every element validated on its own, invalid ones dropped and counted.

export const SCENE_FILE_TYPE = "excalclone";
export const SCENE_FILE_VERSION = 1;
/** Larger files are rejected without parsing them. */
export const MAX_SCENE_FILE_BYTES = 10 * 1024 * 1024;
/** Live elements per canvas (LLD 10). */
export const MAX_SCENE_ELEMENTS = 5000;
/** Raw array entries, checked before any element is validated. */
export const MAX_RAW_SCENE_ELEMENTS = 20_000;
/** Coordinates, sizes and points beyond this (in either direction) are treated as corrupt. */
export const MAX_COORDINATE = 10_000_000;

export interface SceneFile {
  type: typeof SCENE_FILE_TYPE;
  version: typeof SCENE_FILE_VERSION;
  source: string;
  exportedAt: string;
  elements: CanvasElement[];
  appState: { viewBackgroundColor: string };
}

export interface ParseSceneResult {
  elements: CanvasElement[];
  /** Elements that failed validation and were left out. */
  dropped: number;
  /** Short, user-facing reason when the whole file is rejected (elements is then empty). */
  error?: string;
}

/** The file object for the live elements, in zIndex order. */
export function serializeScene(
  elements: Iterable<CanvasElement>,
  now: Date = new Date(),
): SceneFile {
  const live = [...elements]
    .filter((el) => !el.isDeleted)
    .sort((a, b) => a.zIndex - b.zIndex || (a.id < b.id ? -1 : 1));
  return {
    type: SCENE_FILE_TYPE,
    version: SCENE_FILE_VERSION,
    source: SCENE_FILE_TYPE,
    exportedAt: now.toISOString(),
    elements: live,
    appState: { viewBackgroundColor: "#ffffff" },
  };
}

const envelopeSchema = z.object({
  type: z.literal(SCENE_FILE_TYPE),
  version: z.unknown(),
  elements: z.array(z.unknown()),
});

/** UTF-8 byte length, stopping early once it passes `limit`. */
function exceedsUtf8Bytes(text: string, limit: number): boolean {
  if (text.length > limit) return true;
  // A UTF-16 code unit is at most 3 UTF-8 bytes; only count when it could matter.
  if (text.length * 3 <= limit) return false;
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Surrogate halves count 2 each, so a pair is 4 bytes.
    bytes += code < 0x80 ? 1 : code < 0x800 || (code >= 0xd800 && code < 0xe000) ? 2 : 3;
    if (bytes > limit) return true;
  }
  return false;
}

const sane = (value: number) => Number.isFinite(value) && Math.abs(value) <= MAX_COORDINATE;

function hasSaneGeometry(el: CanvasElement): boolean {
  if (![el.x, el.y, el.width, el.height].every(sane)) return false;
  if (!("points" in el) || !el.points) return true;
  return el.points.every(([x, y]) => sane(x) && sane(y));
}

/** An import inserts: an image's src gets the full check, not only the schema's head check. */
const hasValidSrc = (el: CanvasElement) =>
  el.type !== "image" || el.src === undefined || checkImageDataUri(el.src).ok;

const fail = (error: string): ParseSceneResult => ({ elements: [], dropped: 0, error });

const formatCount = (n: number) => n.toLocaleString("en-US");

/** Parses and validates a scene file. Never throws. */
export function parseScene(text: string): ParseSceneResult {
  if (exceedsUtf8Bytes(text, MAX_SCENE_FILE_BYTES))
    return fail("The file is too large (max 10 MB).");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail("The file is not valid JSON.");
  }
  const envelope = envelopeSchema.safeParse(parsed);
  if (!envelope.success) return fail("This is not an Excalclone file.");
  const { version, elements: raw } = envelope.data;
  if (version !== SCENE_FILE_VERSION) {
    const shown = typeof version === "number" || typeof version === "string" ? ` ${version}` : "";
    return fail(`Unsupported file version${shown}.`);
  }
  if (raw.length > MAX_RAW_SCENE_ELEMENTS) {
    return fail(`Too many elements (max ${formatCount(MAX_SCENE_ELEMENTS)}).`);
  }

  const elements: CanvasElement[] = [];
  let dropped = 0;
  for (const candidate of raw) {
    const result = canvasElementSchema.safeParse(candidate);
    if (!result.success || !hasSaneGeometry(result.data) || !hasValidSrc(result.data)) dropped++;
    else if (!result.data.isDeleted) elements.push(result.data);
  }
  if (elements.length > MAX_SCENE_ELEMENTS) {
    return fail(
      `Too many elements (${formatCount(elements.length)}, max ${formatCount(MAX_SCENE_ELEMENTS)}).`,
    );
  }
  return { elements, dropped };
}
