"use client";

// Development-only tools (rendered only when IS_DEV; dead code in production builds).

import { screenToScene } from "@repo/common";
import { useState } from "react";
import type { MouseEvent } from "react";
import { generateStressScene } from "../../lib/canvas/stress-scene";
import type { StressLayout } from "../../lib/canvas/stress-scene";
import { measureText } from "../../lib/canvas/text-measure";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import { measureThumbnails } from "../../lib/thumbnail/measure-thumbnails";
import styles from "./DevTools.module.css";

export function DevTools() {
  const store = useEditorStoreApi();
  const [thumbnailReport, setThumbnailReport] = useState("");

  // Task 3.7: thumbnail time on the current scene, and leaks after 20 in a row.
  const measureThumbnail = async () => {
    setThumbnailReport("running");
    const report = await measureThumbnails(store.getState().elements);
    console.info("Thumbnail x20", report);
    setThumbnailReport(JSON.stringify(report));
  };

  // 1,000 mixed elements from the top-left of the screen, as one undo step (LLD 8.8).
  const insertStress = (layout: StressLayout) => {
    const { elements, viewport, commit } = store.getState();
    const origin = screenToScene({ x: 0, y: 0 }, viewport);
    commit(
      generateStressScene({ layout, origin, measure: measureText, existing: elements.values() }),
      { history: true },
    );
  };

  const clearScene = () => {
    const { elements, commit } = store.getState();
    const live = [...elements.values()].filter((el) => !el.isDeleted);
    commit(
      live.map((el) => ({ ...el, isDeleted: true })),
      { history: true },
    );
  };

  return (
    <div className={styles.tools} role="group" aria-label="Development tools" data-ui-overlay="">
      <span className={styles.badge}>DEV</span>
      <button
        type="button"
        className={styles.button}
        onMouseDown={noFocus}
        onClick={() => insertStress("dense")}
        title="1,000 elements in 3,000 x 2,000"
      >
        Insert 1,000 (dense)
      </button>
      <button
        type="button"
        className={styles.button}
        onMouseDown={noFocus}
        onClick={() => insertStress("spread")}
        title="1,000 elements in 20,000 x 20,000"
      >
        Insert 1,000 (spread)
      </button>
      <button type="button" className={styles.button} onMouseDown={noFocus} onClick={clearScene}>
        Clear scene
      </button>
      <button
        type="button"
        className={styles.button}
        onMouseDown={noFocus}
        onClick={() => void measureThumbnail()}
        data-thumbnail-report={thumbnailReport}
        title="Make the dashboard thumbnail 20 times; results in the console"
      >
        Thumbnail x20
      </button>
    </div>
  );
}

// Keep focus off the button so Space (pan) cannot press it again.
function noFocus(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}
