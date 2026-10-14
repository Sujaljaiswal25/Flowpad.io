import { nanoid } from "nanoid";
import type { CanvasElement, ElementType } from "./element.js";

// Creating and changing elements, LLD section 3.1. Every local change goes through
// bumpElement so it carries a new version for sync.

export type ElementOfType<T extends ElementType> = Extract<CanvasElement, { type: T }>;

/** Only `type` is required; every other field falls back to a default. */
export type NewElementInput<T extends ElementType> = { type: T } & Partial<
  Omit<ElementOfType<T>, "type">
>;

const NONCE_RANGE = 2 ** 31;

function randomNonce(): number {
  return Math.floor(Math.random() * NONCE_RANGE);
}

/** Max zIndex + 1 (1 for an empty scene). Tombstones count, since undo can restore them. */
export function nextZIndex(elements: Iterable<CanvasElement>): number {
  let max = 0;
  for (const element of elements) max = Math.max(max, element.zIndex);
  return max + 1;
}

/** A new element at version 1. Without a zIndex it goes above `existing`. */
export function createElement<T extends ElementType>(
  input: NewElementInput<T>,
  existing: Iterable<CanvasElement> = [],
): ElementOfType<T> {
  const defaults: Omit<CanvasElement, "type"> = {
    id: nanoid(),
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    angle: 0,
    strokeColor: "#1e1e1e",
    fillColor: "transparent",
    strokeWidth: 2,
    strokeStyle: "solid",
    opacity: 100,
    roundness: null,
    groupIds: [],
    zIndex: input.zIndex ?? nextZIndex(existing),
    locked: false,
    version: 1,
    versionNonce: randomNonce(),
    isDeleted: false,
    updatedAt: Date.now(),
  };
  // TypeScript cannot narrow a spread over a generic union member; the shape is checked
  // against canvasElementSchema for every type in the tests.
  return { ...defaults, ...input } as ElementOfType<T>;
}

/** A copy with version + 1, a new versionNonce and updatedAt = now. */
export function bumpElement<T extends CanvasElement>(element: T): T {
  let versionNonce = randomNonce();
  while (versionNonce === element.versionNonce) versionNonce = randomNonce();
  return { ...element, version: element.version + 1, versionNonce, updatedAt: Date.now() };
}
