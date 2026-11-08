"use client";

import type { CanvasElement } from "@repo/common";
import type Konva from "konva";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { Transformer } from "react-konva";
import { groupProps } from "../lib/element-props";
import {
  elementFromNodeTransform,
  limitBoxSize,
  transformableIds,
  transformerSettings,
} from "../lib/transform";
import { useEditorStoreApi } from "../store/editor-store-context";
import { getCanvasTheme } from "@/shared/theme";
import { useRenderTheme } from "../lib/render-theme";

const ANCHOR_SIZE_PX = 9;

/** The element data for a node right now (the same conversion for the preview and the commit). */
function nodeElement(element: CanvasElement, node: Konva.Node): CanvasElement {
  return elementFromNodeTransform(element, {
    x: node.x(),
    y: node.y(),
    scaleX: node.scaleX(),
    scaleY: node.scaleY(),
    rotation: node.rotation(),
  });
}
const ROTATE_ANCHOR_OFFSET_PX = 24;

/**
 * One Konva.Transformer for the selected shapes and text (LLD 8.5 item 5). It lives in the
 * interaction layer and draws in screen pixels, so anchors and border keep their size at any
 * zoom. On transformend every node is converted back to element data, its scale is reset to
 * 1 and the result is committed, all in the same tick.
 */
export function SelectionTransformer({ selected }: { selected: readonly CanvasElement[] }) {
  const store = useEditorStoreApi();
  const colors = getCanvasTheme(useRenderTheme());
  const transformerRef = useRef<Konva.Transformer>(null);
  const cancelling = useRef(false);
  /** transformend fired from an effect cleanup, where flushSync is not allowed. */
  const inCleanup = useRef(false);
  const previewFrame = useRef<number | null>(null);

  const stopPreview = () => {
    if (previewFrame.current !== null) cancelAnimationFrame(previewFrame.current);
    previewFrame.current = null;
  };
  useEffect(() => stopPreview, []);

  const ids = useMemo(() => transformableIds(selected), [selected]);
  const settings = useMemo(() => transformerSettings(selected), [selected]);
  // Changes whenever any selected element is committed (locally, by undo or remotely).
  const versions = selected.map((el) => `${el.id}:${el.version}:${el.versionNonce}`).join("|");

  // Attach the nodes and re-measure after every change; detach on unmount (StrictMode safe).
  useLayoutEffect(() => {
    const transformer = transformerRef.current;
    const scene = transformer?.getStage()?.findOne<Konva.Layer>(".scene");
    if (!transformer || !scene) return;
    // Element groups are the scene layer's direct children: one pass, not a tree search per
    // id (findOne per id is O(selected x nodes), seconds for a 300-element selection).
    const byId = new Map(scene.getChildren().map((node) => [node.id(), node]));
    const nodes = ids
      .map((id) => byId.get(id))
      .filter((node): node is Konva.Group => node?.getClassName() === "Group");
    transformer.nodes(nodes);
    transformer.forceUpdate();
    transformer.getLayer()?.batchDraw();
    return () => {
      // A remote deletion took some nodes out of a running transform (rule 18): the store
      // keeps the transform for the rest, so end it normally (endTransform skips the deleted
      // ones) and the next run attaches and re-measures what is left.
      if (transformer.isTransforming() && store.getState().transform) {
        inCleanup.current = true;
        transformer.stopTransform(); // fires transformend, which commits
        inCleanup.current = false;
      }
      // Unmounted mid-transform (a downgrade to viewer hides the handles): put the nodes
      // back to their element data; the store already dropped the transform.
      if (transformer.isTransforming()) {
        const { elements } = store.getState();
        for (const node of transformer.nodes()) {
          const element = elements.get(node.id());
          if (element) node.setAttrs({ ...groupProps(element), scaleX: 1, scaleY: 1 });
        }
        cancelling.current = true;
        transformer.stopTransform();
        cancelling.current = false;
      }
      transformer.nodes([]);
    };
  }, [ids, versions, store]);

  // Escape during a transform: stop it and put every node back to its element data.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const transformer = transformerRef.current;
      if (event.key !== "Escape" || !transformer?.isTransforming()) return;
      cancelling.current = true;
      transformer.stopTransform(); // fires transformend, which sees `cancelling`
      cancelling.current = false;
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const onTransformStart = () => {
    store.getState().beginTransform(ids);
  };

  // Bound arrows follow live (LLD 8.6): at most once per animation frame, only when some
  // arrow is bound to the transformed shapes.
  const onTransform = () => {
    if (previewFrame.current !== null || !store.getState().transform?.boundArrowIds.length) return;
    previewFrame.current = requestAnimationFrame(() => {
      previewFrame.current = null;
      const transformer = transformerRef.current;
      const { elements, transform } = store.getState();
      if (!transformer || !transform) return;
      const preview: CanvasElement[] = [];
      for (const node of transformer.nodes()) {
        const element = elements.get(node.id());
        if (element) preview.push(nodeElement(element, node));
      }
      store.getState().previewTransform(preview);
    });
  };

  const onTransformEnd = () => {
    stopPreview();
    const transformer = transformerRef.current;
    if (!transformer) return;
    const { elements } = store.getState();
    const nodes = transformer.nodes();

    if (cancelling.current) {
      for (const node of nodes) {
        const element = elements.get(node.id());
        if (element) {
          node.setAttrs({ ...groupProps(element), scaleX: 1, scaleY: 1, skewX: 0, skewY: 0 });
        }
      }
      store.getState().cancelTransform();
      transformer.forceUpdate();
      return;
    }

    const updated: CanvasElement[] = [];
    for (const node of nodes) {
      const element = elements.get(node.id());
      if (!element) continue;
      updated.push(nodeElement(element, node));
      // Konva nodes never keep scale: the size now lives in the element data.
      node.setAttrs({ scaleX: 1, scaleY: 1, skewX: 0, skewY: 0 });
    }
    // Same tick as the scale reset, so no frame shows the old size at scale 1 (in a cleanup
    // React is already committing, so the update simply joins that render).
    if (inCleanup.current) store.getState().endTransform(updated);
    else flushSync(() => store.getState().endTransform(updated));
    transformer.forceUpdate();
  };

  return (
    <Transformer
      ref={transformerRef}
      name="selection-transformer"
      keepRatio={settings.keepRatio}
      enabledAnchors={settings.enabledAnchors}
      flipEnabled={false}
      ignoreStroke
      boundBoxFunc={limitBoxSize}
      anchorSize={ANCHOR_SIZE_PX}
      anchorCornerRadius={2}
      anchorStroke={colors.anchorStroke}
      anchorStrokeWidth={1}
      anchorFill={colors.anchorFill}
      borderStroke={colors.selection}
      borderStrokeWidth={1}
      rotateAnchorOffset={ROTATE_ANCHOR_OFFSET_PX}
      onTransformStart={onTransformStart}
      onTransform={onTransform}
      onTransformEnd={onTransformEnd}
    />
  );
}
