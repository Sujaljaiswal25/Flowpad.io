"use client";

import type { CanvasElement } from "@repo/common";
import { useCallback, useSyncExternalStore } from "react";
import { Image, Rect } from "react-konva";
import { IMAGE_PLACEHOLDER_FILL, IMAGE_PLACEHOLDER_STROKE } from "@/shared/theme";
import { imageCache } from "../../lib/images/image-cache";

/**
 * An image element (LLD 8.4): the decoded bitmap from the module cache (keyed by src, so a
 * culled node that comes back draws at once), stretched to the box like the SVG export.
 * While decoding, or when the src is invalid or broken, a placeholder box. The decode state
 * is in the cache, not in this component; ElementNode's memo (id, version, versionNonce)
 * is unaffected because only this component re-renders when the decode finishes.
 */
export function ImageShape({ element }: { element: Extract<CanvasElement, { type: "image" }> }) {
  const src = element.src ?? "";
  const subscribe = useCallback(
    (listener: () => void) => imageCache.subscribe(src, listener),
    [src],
  );
  const snapshot = useCallback(() => imageCache.peek(src), [src]);
  const entry = useSyncExternalStore(subscribe, snapshot, snapshot);
  if (entry.status === "ready") {
    return (
      <Image
        image={entry.image}
        width={element.width}
        height={element.height}
        perfectDrawEnabled={false}
      />
    );
  }
  return (
    <Rect
      width={element.width}
      height={element.height}
      fill={IMAGE_PLACEHOLDER_FILL}
      stroke={IMAGE_PLACEHOLDER_STROKE}
      strokeWidth={1}
      strokeScaleEnabled={false}
      perfectDrawEnabled={false}
    />
  );
}
