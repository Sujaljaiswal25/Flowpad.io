"use client";

import { screenToScene } from "@repo/common";
import { useEffect } from "react";
import type { RefObject } from "react";
import { insertImageFiles } from "../lib/images/insert-image-files";
import { filesFrom } from "../lib/images/insert-images";
import { toContainerPoint } from "../lib/pointer";
import { isModalOpen } from "../lib/shortcuts";
import { useEditorStoreApi } from "../store/editor-store-context";

const hasFiles = (event: DragEvent) =>
  !!event.dataTransfer && Array.from(event.dataTransfer.types).includes("Files");

/**
 * Image files dropped on the canvas are inserted centered on the drop point, all of them in
 * ONE commit (insertImageFiles). A viewer gets the "View only" hint. Files dropped anywhere
 * else on the page are refused, so the browser never opens them in place of the editor.
 */
export function useImageDrop(containerRef: RefObject<HTMLDivElement | null>): void {
  const store = useEditorStoreApi();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      const accept = store.getState().canEdit && !isModalOpen();
      if (event.dataTransfer) event.dataTransfer.dropEffect = accept ? "copy" : "none";
    };

    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (isModalOpen()) return;
      if (!store.getState().canEdit) {
        store.getState().noteReadOnly();
        return;
      }
      const files = filesFrom(event.dataTransfer);
      const point = toContainerPoint(event, container.getBoundingClientRect());
      const center = screenToScene(point, store.getState().viewport);
      void insertImageFiles(store, files, center).then((message) => {
        if (message) store.getState().showNotice(message);
      });
    };

    const refuseElsewhere = (event: DragEvent) => {
      if (!hasFiles(event) || (event.target instanceof Node && container.contains(event.target))) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
    };

    container.addEventListener("dragover", onDragOver);
    container.addEventListener("drop", onDrop);
    window.addEventListener("dragover", refuseElsewhere);
    window.addEventListener("drop", refuseElsewhere);
    return () => {
      container.removeEventListener("dragover", onDragOver);
      container.removeEventListener("drop", onDrop);
      window.removeEventListener("dragover", refuseElsewhere);
      window.removeEventListener("drop", refuseElsewhere);
    };
  }, [containerRef, store]);
}
