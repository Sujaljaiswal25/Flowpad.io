"use client";

import { useRef, useState } from "react";
import { selectHasContent } from "../../lib/canvas/scene-selectors";
import { afterPaint } from "../../lib/export/after-paint";
import { downloadBlob, exportFileName } from "../../lib/export/download";
import type { ExportScale } from "../../lib/export/limits";
import { exportPng } from "../../lib/export/png";
import { useEditorStore, useEditorStoreApi } from "../../lib/store/editor-store-context";
import { Modal } from "./Modal";
import styles from "./Modal.module.css";

/** Scene units around the exported content. */
export const EXPORT_PADDING = 16;
const SCALES: readonly ExportScale[] = [1, 2, 3];

/**
 * Plain PNG export (PRD EXP-1): scale, background and selection only. The full export
 * dialog (PNG and SVG, preview) replaces this in task 2.4.
 */
export function ExportImageDialog({ onClose }: { onClose(): void }) {
  const store = useEditorStoreApi();
  const hasContent = useEditorStore(selectHasContent);
  const hasSelection = useEditorStore((s) => s.selectedIds.size > 0);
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
      const result = await exportPng(store.getState(), {
        scale,
        background,
        padding: EXPORT_PADDING,
        selectionOnly: selectionOnly && hasSelection,
      });
      if ("error" in result) {
        setMessage({ text: result.error, error: true });
        return;
      }
      downloadBlob(result.blob, exportFileName(new Date(), "png"));
      if (result.scale < scale) {
        setMessage({
          text: `Exported at ${result.scale}× (${scale}× would be larger than the browser allows).`,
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
        <span>PNG</span>
      </fieldset>
      <fieldset className={styles.field} disabled={exporting}>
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
          {exporting ? "Exporting..." : "Export PNG"}
        </button>
      </div>
    </Modal>
  );
}
