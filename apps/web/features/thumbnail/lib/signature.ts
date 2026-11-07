import type { CanvasElement } from "@repo/common";

/**
 * Exactly what a thumbnail shows: every live element's id, version and nonce, sorted. Only
 * computed for the final "did it change?" decision, not on every commit. "" when empty.
 */
export function sceneSignature(elements: ReadonlyMap<string, CanvasElement>): string {
  const parts: string[] = [];
  for (const element of elements.values()) {
    if (!element.isDeleted) parts.push(`${element.id}:${element.version}:${element.versionNonce}`);
  }
  return parts.sort().join("|");
}
