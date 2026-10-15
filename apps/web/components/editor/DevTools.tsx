"use client";

// TODO(task 1.13): remove these development-only tools.

import { createElement, screenToScene } from "@repo/common";
import type { CanvasElement } from "@repo/common";
import type { MouseEvent } from "react";
import { useEditorStoreApi } from "../../lib/store/editor-store-context";
import styles from "./DevTools.module.css";

/** One sample of every rendered type, laid out from a top-left scene point. */
function sampleElements(
  origin: { x: number; y: number },
  existing: CanvasElement[],
): CanvasElement[] {
  const at = (col: number, row: number) => ({ x: origin.x + col * 260, y: origin.y + row * 180 });
  const specs = [
    createElement({
      type: "rectangle",
      ...at(0, 0),
      width: 200,
      height: 110,
      roundness: 16,
      fillColor: "#a5d8ff",
      text: "Rounded rectangle with text",
    }),
    createElement({
      type: "ellipse",
      ...at(1, 0),
      width: 200,
      height: 110,
      strokeColor: "#e03131",
      fillColor: "#ffc9c9",
      opacity: 70,
      text: "Ellipse 70%",
    }),
    createElement({
      type: "diamond",
      ...at(2, 0),
      width: 180,
      height: 130,
      strokeColor: "#2f9e44",
      fillColor: "#b2f2bb",
      strokeStyle: "dashed",
      text: "Dashed",
    }),
    createElement({
      type: "line",
      ...at(0, 1),
      width: 200,
      height: 60,
      strokeWidth: 3,
      strokeStyle: "dotted",
      points: [
        [0, 60],
        [80, 0],
        [200, 40],
      ],
    }),
    createElement({
      type: "arrow",
      ...at(1, 1),
      width: 220,
      height: 70,
      strokeColor: "#1971c2",
      points: [
        [0, 70],
        [220, 0],
      ],
      startArrowhead: "triangle",
      endArrowhead: "arrow",
      text: "label",
    }),
    createElement({
      type: "text",
      ...at(2, 1),
      width: 190,
      height: 35,
      angle: Math.PI / 12,
      fontSize: 28,
      text: "Rotated text",
    }),
  ];
  // Stack above existing elements, in order.
  let z = Math.max(0, ...existing.map((el) => el.zIndex));
  return specs.map((el) => ({ ...el, zIndex: ++z }));
}

export function DevTools() {
  const store = useEditorStoreApi();

  const insertSamples = () => {
    const { elements, viewport, commit } = store.getState();
    const origin = screenToScene({ x: 80, y: 80 }, viewport);
    commit(sampleElements(origin, [...elements.values()]), { history: true });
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
      <button type="button" className={styles.button} onMouseDown={noFocus} onClick={insertSamples}>
        Insert samples
      </button>
      <button type="button" className={styles.button} onMouseDown={noFocus} onClick={clearScene}>
        Clear scene
      </button>
    </div>
  );
}

// Keep focus off the button so Space (pan) cannot press it again.
function noFocus(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}
