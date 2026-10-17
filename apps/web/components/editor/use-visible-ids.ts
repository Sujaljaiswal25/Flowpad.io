"use client";

import { useEffect, useMemo, useState } from "react";
import { createCuller, viewBounds } from "../../lib/canvas/culling";
import { alwaysRenderedIds, sceneOrder } from "../../lib/canvas/scene-selectors";
import { measureText } from "../../lib/canvas/text-measure";
import type { EditorStore } from "../../lib/store/editor-store";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import type { Size } from "./use-container-size";

/**
 * Ids the scene layer renders, bottom to top (LLD 8.8): culled to the viewport plus a margin,
 * recomputed at most once per animation frame on pan and zoom, and at once when elements or
 * the always-rendered set change. The array keeps its identity while the ids stay the same,
 * so the layer does not re-render.
 */
export function useVisibleIds(size: Size): string[] {
  const store = useEditorStoreApi();
  const cull = useMemo(() => createCuller(measureText), []);
  const compute = useMemo(
    () => (state: EditorStore) =>
      cull(sceneOrder(state.elements), viewBounds(state.viewport, size), alwaysRenderedIds(state)),
    [cull, size],
  );
  const [ids, setIds] = useState(() => compute(store.getState()));

  useEffect(() => {
    let frame = 0;
    const run = () => {
      frame = 0;
      setIds(compute(store.getState()));
    };
    run();
    const unsubscribe = store.subscribe((state, prev) => {
      if (
        state.elements !== prev.elements ||
        state.selectedIds !== prev.selectedIds ||
        state.move?.ids !== prev.move?.ids ||
        state.transform !== prev.transform ||
        state.pointEdit?.id !== prev.pointEdit?.id ||
        state.textEdit?.id !== prev.textEdit?.id
      ) {
        if (frame) cancelAnimationFrame(frame);
        run();
      } else if (state.viewport !== prev.viewport && !frame) {
        frame = requestAnimationFrame(run);
      }
    });
    return () => {
      unsubscribe();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [store, compute]);

  return ids;
}
