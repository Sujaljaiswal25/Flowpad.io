"use client";

import type { CanvasElement } from "@repo/common";
import { useCallback, useSyncExternalStore } from "react";
import { Group, Image, Line, Rect } from "react-konva";
import { getCanvasTheme } from "@/shared/theme";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";
import { imageCache } from "../../lib/images/image-cache";

/**
 * An image element (LLD 8.4): the decoded bitmap from the module cache (keyed by src, so a
 * culled node that comes back draws at once), stretched to the box like the SVG export.
 * While decoding, a placeholder box; when the src is invalid or does not decode, the box is
 * crossed out. The decode state is in the cache, not in this component; ElementNode's memo (id, version, versionNonce)
 * is unaffected because only this component re-renders when the decode finishes.
 * Theme (rule U2): image PIXELS are never recolored, in any theme; only the placeholder box
 * follows the render theme.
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
  const colors = getCanvasTheme(theme);
  const { width, height } = element;
  const outline = {
    stroke: colors.imagePlaceholderStroke,
    strokeWidth: 1,
    strokeScaleEnabled: false,
    perfectDrawEnabled: false,
  };
  const box = (
    <Rect width={width} height={height} fill={colors.imagePlaceholderFill} {...outline} />
  );
  if (entry.status === "loading") return box;
  return (
    <Group>
      {box}
      <Line points={[0, 0, width, height]} {...outline} />
      <Line points={[width, 0, 0, height]} {...outline} />
    </Group>
  );
}
