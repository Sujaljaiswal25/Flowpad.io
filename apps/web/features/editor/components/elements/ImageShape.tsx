"use client";

import type { CanvasElement } from "@repo/common";
import { useCallback, useSyncExternalStore } from "react";
import { Image, Rect } from "react-konva";
import { getCanvasTheme } from "@/shared/theme";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";
import { imageCache } from "../../lib/images/image-cache";

/**
 * An image element (LLD 8.4): the decoded bitmap from the module cache (keyed by src, so a
 * culled node that comes back draws at once), stretched to the box like the SVG export.
 * While decoding, or when the src is invalid or broken, a placeholder box. The decode state
 * is in the cache, not in this component; ElementNode's memo (id, version, versionNonce)
 * is unaffected because only this component re-renders when the decode finishes.
 * Theme (rule U2): image PIXELS are never recolored, in any theme; only the placeholder box
 * follows the render theme. TODO(U7): revisit if images get a dark-mode treatment.
 */
export function ImageShape({
  element,
  theme,
}: {
  element: Extract<CanvasElement, { type: "image" }>;
  theme: ResolvedTheme;
}) {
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
      fill={getCanvasTheme(theme).imagePlaceholderFill}
      stroke={getCanvasTheme(theme).imagePlaceholderStroke}
      strokeWidth={1}
      strokeScaleEnabled={false}
      perfectDrawEnabled={false}
    />
  );
}
