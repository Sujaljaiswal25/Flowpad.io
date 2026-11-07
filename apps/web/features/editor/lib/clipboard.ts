import { canvasElementSchema } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import { z } from "zod";

// Copy, cut and paste (PRD ED-7). The clipboard holds JSON with a type marker, written and
// read through the native copy/cut/paste events; an in-memory copy is the fallback when the
// system clipboard is unavailable. The system clipboard always wins when both exist.

export const CLIPBOARD_TYPE = "excalclone-clipboard";
const CLIPBOARD_VERSION = 1;
/** Larger clipboard text is ignored without parsing it. */
export const MAX_CLIPBOARD_BYTES = 5 * 1024 * 1024;
/**
 * At most this many elements per paste. A paste is one commit; the WsAdapter splits it into
 * messages of at most 200 elements (chunkElements).
 */
export const MAX_PASTE_ELEMENTS = 1000;
/** Each paste of the same content lands this much further away (screen pixels). */
export const PASTE_OFFSET_PX = 10;

const envelopeSchema = z.object({
  type: z.literal(CLIPBOARD_TYPE),
  version: z.literal(CLIPBOARD_VERSION),
  elements: z.array(z.unknown()),
});

export function serializeClipboard(elements: readonly CanvasElement[]): string {
  return JSON.stringify({ type: CLIPBOARD_TYPE, version: CLIPBOARD_VERSION, elements });
}

/** Shown when a copy would be over MAX_CLIPBOARD_BYTES (images make this reachable). */
export const COPY_TOO_LARGE = "Selection is too large to copy";

/** Over MAX_CLIPBOARD_BYTES in UTF-8: never written by copy, never parsed by paste. */
export function clipboardTooLarge(text: string): boolean {
  if (text.length > MAX_CLIPBOARD_BYTES) return true;
  // A UTF-16 character is at most 3 UTF-8 bytes; only measure when it could matter.
  if (text.length * 3 <= MAX_CLIPBOARD_BYTES) return false;
  return new TextEncoder().encode(text).length > MAX_CLIPBOARD_BYTES;
}

/**
 * Elements from clipboard text, or null when the text is not ours (foreign text, other JSON,
 * unknown version, over 5 MB) or holds no valid element. Invalid elements are dropped and
 * the count is capped at MAX_PASTE_ELEMENTS.
 */
export function parseClipboard(text: string): CanvasElement[] | null {
  if (clipboardTooLarge(text)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const envelope = envelopeSchema.safeParse(parsed);
  if (!envelope.success) return null;
  const elements: CanvasElement[] = [];
  for (const candidate of envelope.data.elements) {
    if (elements.length >= MAX_PASTE_ELEMENTS) break;
    const element = canvasElementSchema.safeParse(candidate);
    if (element.success) elements.push(element.data);
  }
  return elements.length > 0 ? elements : null;
}

/**
 * The in-memory fallback copy and the paste offset counter: pasting the same content again
 * moves one more step; a new copy (or different content) starts over at one step.
 */
export class ClipboardMemory {
  text: string | null = null;
  private stepText: string | null = null;
  private steps = 0;

  remember(text: string): void {
    this.text = text;
    this.stepText = text;
    this.steps = 0;
  }

  nextPasteStep(text: string): number {
    if (text !== this.stepText) {
      this.stepText = text;
      this.steps = 0;
    }
    this.steps += 1;
    return this.steps;
  }
}
