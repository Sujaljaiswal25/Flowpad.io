"use client";

import { useRef, useState } from "react";
import { selectHasContent } from "../../lib/canvas/scene-selectors";
import { afterPaint } from "../../lib/export/after-paint";
import { downloadBlob, exportFileName } from "../../lib/export/download";
import type { ExportScale } from "../../lib/export/limits";
import { exportPng } from "../../lib/export/png";
import { exportSvg } from "../../lib/export/svg";
import { useEditorStore, useEditorStoreApi } from "../../lib/store/editor-store-context";
import { Modal } from "./Modal";
import styles from "./Modal.module.css";

/** Scene units around the exported content. */
export const EXPORT_PADDING = 16;
const SCALES: readonly ExportScale[] = [1, 2, 3];
const FORMATS = ["png", "svg"] as const;
type Format = (typeof FORMATS)[number];

/**
 * Plain image export (PRD EXP-1, EXP-4): PNG or SVG, background and selection only, and a
 * scale for PNG (SVG is vector: always 1). The full export dialog replaces this in task 2.4.
 */
export function ExportImageDialog({ onClose }: { onClose(): void }) {
  const store = useEditorStoreApi();
  const hasContent = useEditorStore(selectHasContent);
  const hasSelection = useEditorStore((s) => s.selectedIds.size > 0);
  const [format, setFormat] = useState<Format>("png");
  const [scale, setScale] = useState<ExportScale>(2);
  const [background, setBackground] = useState(true);
  const [selectionOnly, setSelectionOnly] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  /** Guards against a double click before the disabled state has rendered. */
  const running = useRef(false);
  const exportRef = useRef<HTMLButtonElement>(null);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setExporting(true);
    setMessage(null);
    try {
      await afterPaint(); // "Exporting..." shows before the work starts.
      const options = {
        background,
        padding: EXPORT_PADDING,
        selectionOnly: selectionOnly && hasSelection,
      };
      const scene = store.getState();
      const result =
        format === "png"
          ? await exportPng(scene, { ...options, scale })
          : { ...(await exportSvg(scene, { ...options, scale: 1 })), scale };
      if ("error" in result) {
        setMessage({ text: result.error, error: true });
        return;
      }
      downloadBlob(result.blob, exportFileName(new Date(), format));
      const used = result.scale;
      if (used < scale) {
        setMessage({
          text: `Exported at ${used}× (${scale}× would be larger than the browser allows).`,
          error: false,
        });
        return;
      }
      onClose();
    } finally {
      running.current = false;
      setExporting(false);
    }
  };

  const close = () => {
    if (!running.current) onClose();
  };

  return (
    <Modal
      title="Export image"
      onClose={close}
      initialFocusRef={exportRef}
      focusKey={exporting}
      busy={exporting}
    >
      <fieldset className={styles.field} disabled={exporting}>
        <legend>Format</legend>
        <div className={styles.choices}>
          {FORMATS.map((value) => (
            <label key={value} className={styles.choice}>
              <input
                type="radio"
                name="export-format"
                checked={format === value}
                onChange={() => {
                  setFormat(value);
                  setMessage(null);
                }}
              />
              {value.toUpperCase()}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles.field} disabled={exporting} hidden={format === "svg"}>
        <legend>Scale</legend>
        <div className={styles.choices}>
          {SCALES.map((value) => (
            <label key={value} className={styles.choice}>
              <input
                type="radio"
                name="export-scale"
                checked={scale === value}
                onChange={() => setScale(value)}
              />
              {value}×
            </label>
          ))}
        </div>
      </fieldset>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={background}
          disabled={exporting}
          onChange={(event) => setBackground(event.target.checked)}
        />
        <span>Background</span>
      </label>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={selectionOnly && hasSelection}
          disabled={exporting || !hasSelection}
          onChange={(event) => setSelectionOnly(event.target.checked)}
        />
        <span>Selected elements only</span>
      </label>
      {!hasContent && <p className={styles.note}>Nothing to export: the canvas is empty.</p>}
      {message && (
        <p className={message.error ? styles.error : styles.note} role="alert">
          {message.text}
        </p>
      )}
      <div className={styles.actions}>
        <button type="button" className={styles.button} onClick={close} disabled={exporting}>
          {message ? "Close" : "Cancel"}
        </button>
        <button
          ref={exportRef}
          type="button"
          className={`${styles.button} ${styles.primary}`}
          onClick={() => void run()}
          disabled={exporting || !hasContent}
        >
          {exporting ? "Exporting..." : `Export ${format.toUpperCase()}`}
        </button>
      </div>
    </Modal>
  );
}
