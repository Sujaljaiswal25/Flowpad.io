"use client";

import type { CanvasElement } from "@repo/common";
import { useEffect, useRef, useState } from "react";
import { PREVIEW_MAX_ELEMENTS } from "../../lib/export/export-options";
import { sceneSvg } from "../../lib/export/svg";
import styles from "./ExportDialog.module.css";

/** Updates wait this long after the last change (option clicks, scene edits). */
const PREVIEW_DEBOUNCE_MS = 150;

interface ExportPreviewProps {
  elements: readonly CanvasElement[];
  background: boolean;
  padding: number;
  /** Byte size of the previewed SVG (the exported SVG file is identical), or null. */
  onSvgBytes(bytes: number | null): void;
}

/**
 * Live preview: the export as SVG at 1x (sceneSvg, the same text the SVG file gets) in an
 * <img> from a blob URL, on a checkerboard so transparency shows. Never inserted as HTML:
 * an <img> runs no scripts. Depends only on the elements, background and padding (not on
 * format or scale). Debounced; stale results are dropped (request counter); every blob URL
 * is revoked when replaced or when the dialog closes, also mid-render.
 */
export function ExportPreview({ elements, background, padding, onSvgBytes }: ExportPreviewProps) {
  const [url, setUrl] = useState<string | null>(null);
  const request = useRef(0);
  const current = useRef<string | null>(null);
  const reportBytes = useRef(onSvgBytes);
  const skipped = elements.length > PREVIEW_MAX_ELEMENTS;

  useEffect(() => {
    reportBytes.current = onSvgBytes;
  }, [onSvgBytes]);

  useEffect(() => {
    const replace = (next: string | null) => {
      if (current.current) URL.revokeObjectURL(current.current);
      current.current = next;
      setUrl(next);
    };
    const id = ++request.current;
    if (elements.length === 0 || skipped) {
      replace(null);
      reportBytes.current(null);
      return;
    }
    const timer = setTimeout(() => {
      void document.fonts.ready.then(() => {
        if (id !== request.current) return; // a newer request or the dialog closed
        const blob = new Blob([sceneSvg(elements, { background, padding, scale: 1 })], {
          type: "image/svg+xml",
        });
        replace(URL.createObjectURL(blob));
        reportBytes.current(blob.size);
      });
    }, PREVIEW_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [elements, background, padding, skipped]);

  // Closing the dialog: drop any pending render and free the last URL.
  useEffect(
    () => () => {
      request.current++;
      if (current.current) URL.revokeObjectURL(current.current);
      current.current = null;
    },
    [],
  );

  return (
    <figure className={styles.preview}>
      <figcaption className={styles.caption}>Preview</figcaption>
      <div className={styles.checkerboard} data-testid="export-preview">
        {skipped ? (
          <p className={styles.skipped}>
            Preview skipped ({elements.length.toLocaleString("en-US")} elements)
          </p>
        ) : url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a blob: URL of our own SVG; next/image cannot load or optimize it
          <img className={styles.image} src={url} alt="Preview of the exported image" />
        ) : null}
      </div>
    </figure>
  );
}
