"use client";

import { memo, useMemo } from "react";
import { Layer } from "react-konva";
import { elementSelectors } from "../lib/scene-selectors";
import { useEditorStore } from "../store/editor-store-context";
import type { Size } from "../hooks/use-container-size";
import { useVisibleIds } from "../hooks/use-visible-ids";
import { useRenderTheme } from "../lib/render-theme";
import type { ResolvedTheme } from "@/shared/ui/lib/theme-cookie";
import { ElementNode, ElementShape } from "./elements/ElementNode";

/**
 * Committed elements, bottom to top by zIndex, culled to the viewport (LLD 8.8). Tombstones are
 * not drawn. Nothing here is hit by Konva (selection is geometry hit-testing), so the layer does
 * not listen and Konva draws no hit graph for it. The render theme is passed down as a prop,
 * so a theme change re-renders each element node once (elementNodePropsEqual).
 */
export const SceneLayer = memo(function SceneLayer({ size }: { size: Size }) {
  const ids = useVisibleIds(size);
  const theme = useRenderTheme();
  return (
    <Layer name="scene" listening={false}>
      {ids.map((id) => (
        <SceneElement key={id} id={id} theme={theme} />
      ))}
    </Layer>
  );
});

/**
 * One element, subscribed to its own data only: a commit of another element does not
 * re-render it. Moving elements get the not-yet-committed offset; arrows bound to dragged or
 * transformed shapes are drawn from preview data (unmemoized, it changes without a version).
 */
const SceneElement = memo(function SceneElement({
  id,
  theme,
}: {
  id: string;
  theme: ResolvedTheme;
}) {
  const element = useEditorStore(useMemo(() => elementSelectors.element(id), [id]));
  const dx = useEditorStore(useMemo(() => elementSelectors.offsetX(id), [id]));
  const dy = useEditorStore(useMemo(() => elementSelectors.offsetY(id), [id]));
  const hidden = useEditorStore(useMemo(() => elementSelectors.hidden(id), [id]));
  const hideText = useEditorStore(useMemo(() => elementSelectors.hideText(id), [id]));
  const faded = useEditorStore(useMemo(() => elementSelectors.faded(id), [id]));
  const preview = useEditorStore(useMemo(() => elementSelectors.preview(id), [id]));
  const offset = useMemo(() => (dx !== 0 || dy !== 0 ? { dx, dy } : undefined), [dx, dy]);

  if (!element || element.isDeleted || hidden) return null;
  if (preview) return <ElementShape element={preview} theme={theme} />;
  return (
    <ElementNode
      element={element}
      theme={theme}
      offset={offset}
      hideText={hideText}
      faded={faded}
    />
  );
});
