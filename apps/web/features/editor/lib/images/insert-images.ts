import {
  IMAGE_MAX_DISPLAY_SIZE,
  MAX_IMAGES_PER_CANVAS,
  MAX_IMAGES_PER_GUEST_CANVAS,
  MAX_SCENE_ELEMENTS,
  screenToScene,
} from "@repo/common";
import type { Point, Viewport } from "@repo/common";

// Pure rules for inserting images (PRD ED-3): placement on the view and user messages.

/** An inserted image fits in this share of the shorter view side. */
export const IMAGE_VIEW_FRACTION = 0.6;
/** Several images at once are cascaded by this many screen pixels. */
export const IMAGE_CASCADE_PX = 20;

type Size = { width: number; height: number };

/** The view center in scene coordinates. */
export function viewCenter(viewport: Viewport, size: Size): Point {
  return screenToScene({ x: size.width / 2, y: size.height / 2 }, viewport);
}

/** Max display size and cascade step in scene units for the current zoom and view. */
export function imagePlacement(viewport: Viewport, size: Size): { maxSize: number; step: number } {
  const fitView = (IMAGE_VIEW_FRACTION * Math.min(size.width, size.height)) / viewport.scale;
  return {
    maxSize: Math.max(1, Math.min(IMAGE_MAX_DISPLAY_SIZE, fitView)),
    step: IMAGE_CASCADE_PX / viewport.scale,
  };
}

/** Files of a drop or paste (`files`, or file items when `files` is empty). */
export function filesFrom(data: Pick<DataTransfer, "files" | "items"> | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  if (files.length > 0) return files;
  const fromItems: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    const file = item.kind === "file" ? item.getAsFile() : null;
    if (file) fromItems.push(file);
  }
  return fromItems;
}

export const INSERT_REFUSED = {
  busy: "Finish the current action on the canvas first, then try again.",
  notLoaded: "The canvas is still loading. Try again in a moment.",
  tooMany: `The canvas is full (${MAX_SCENE_ELEMENTS.toLocaleString("en-US")} elements).`,
} as const;

/** A paste, duplicate, Alt-drag or import refused as a whole by the image cap. */
export const IMAGE_CAP_REFUSED =
  `Nothing was added: that would go over the image limit. Guests can have ` +
  `${MAX_IMAGES_PER_GUEST_CANVAS} images per canvas, signed-in users ${MAX_IMAGES_PER_CANVAS}.`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The message when nothing more fits under `cap`, with a sign-in hint on guest canvases. */
export function imageLimitMessage(cap: number, skipped: number, inserted: number): string {
  const guest =
    cap === MAX_IMAGES_PER_GUEST_CANVAS && cap < MAX_IMAGES_PER_CANVAS
      ? ` Sign in to add up to ${MAX_IMAGES_PER_CANVAS}.`
      : "";
  const head =
    inserted > 0
      ? `Image limit reached (${cap} per canvas): ${plural(skipped, "image")} skipped.`
      : `This canvas already has ${cap} images, the most allowed.`;
  return head + guest;
}

export interface InsertSummary {
  /** Files picked, dropped or pasted. */
  files: number;
  inserted: number;
  /** Left out because of the image cap. */
  overCap: number;
  /** Load errors, in file order. */
  errors: readonly string[];
  cap: number;
}

/** What to tell the user after an insert, or null when everything went in. */
export function insertImagesMessage(summary: InsertSummary): string | null {
  const parts: string[] = [];
  if (summary.overCap > 0) {
    parts.push(imageLimitMessage(summary.cap, summary.overCap, summary.inserted));
  }
  const [first] = summary.errors;
  if (first !== undefined) {
    parts.push(
      summary.files === 1
        ? first
        : `${summary.errors.length} of ${summary.files} files could not be inserted. ${first}`,
    );
  }
  return parts.length > 0 ? parts.join(" ") : null;
}
