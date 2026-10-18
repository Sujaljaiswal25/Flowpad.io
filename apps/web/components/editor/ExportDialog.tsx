"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { selectHasContent } from "../../lib/canvas/scene-selectors";
import { measureText } from "../../lib/canvas/text-measure";
import { afterPaint } from "../../lib/export/after-paint";
import { copiedMessage, copyPng } from "../../lib/export/copy-png";
import { downloadBlob, exportFileName } from "../../lib/export/download";
import { elementsToExport } from "../../lib/export/export-elements";
import {
  PADDING_PRESETS,
  effectiveOptions,
  formatBytes,
  outputSize,
  recallOptions,
  rememberOptions,
} from "../../lib/export/export-options";
import type { ExportFormat, ExportOptions } from "../../lib/export/export-options";
import type { ExportScale } from "../../lib/export/limits";
import { exportPng } from "../../lib/export/png";
import { exportSvg } from "../../lib/export/svg";
import { useEditorStore, useEditorStoreApi } from "../../lib/store/editor-store-context";
import styles from "./ExportDialog.module.css";
import { ExportPreview } from "./ExportPreview";
import { Modal } from "./Modal";
import modalStyles from "./Modal.module.css";

const FORMATS: readonly ExportFormat[] = ["png", "svg"];
const SCALES: readonly ExportScale[] = [1, 2, 3];

type Message = { text: string; error: boolean };

/**
 * Export image (PRD EXP-6, LLD 9): PNG or SVG, scale (PNG), background, padding, selection
 * only, a live SVG preview, the output size and, after an export, the file size. Options are
 * remembered for this session (selection only is always off when it opens). Stays open after
 * an export; Escape or Close returns focus to the menu button (MainMenu).
 */
export function ExportDialog({ onClose }: { onClose(): void }) {
  const store = useEditorStoreApi();
  const sceneElements = useEditorStore((s) => s.elements);
  const selectedIds = useEditorStore((s) => s.selectedIds);
  const hasContent = useEditorStore(selectHasContent);
  const hasSelection = selectedIds.size > 0;
  const [options, setOptions] = useState<ExportOptions>(recallOptions);
  const [exporting, setExporting] = useState(false);
  const [copying, setCopying] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [svgBytes, setSvgBytes] = useState<number | null>(null);
  /** One export or copy at a time; guards against a double click before the disabled state renders. */
  const running = useRef(false);
  const working = exporting || copying;
  const exportRef = useRef<HTMLButtonElement>(null);

  useEffect(() => rememberOptions(options), [options]);

  const effective = useMemo(() => effectiveOptions(options, hasSelection), [options, hasSelection]);
  const elements = useMemo(
    () => elementsToExport(sceneElements, selectedIds, effective.selectionOnly),
    [sceneElements, selectedIds, effective.selectionOnly],
  );
  const size = useMemo(() => outputSize(elements, effective, measureText), [elements, effective]);
  const tooLarge = size !== null && "error" in size;

  const set = <K extends keyof ExportOptions>(key: K, value: ExportOptions[K]) => {
    setOptions((previous) => ({ ...previous, [key]: value }));
    setMessage(null);
    setSaved(null);
  };
  const onSvgBytes = useCallback((bytes: number | null) => setSvgBytes(bytes), []);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    setExporting(true);
    setMessage(null);
    setSaved(null);
    try {
      await afterPaint(); // "Exporting..." shows before the work starts.
      const scene = store.getState();
      const result =
        effective.format === "png"
          ? await exportPng(scene, effective)
          : { ...(await exportSvg(scene, effective)), scale: 1 as ExportScale };
      if ("error" in result) {
        setMessage({ text: result.error, error: true });
        return;
      }
      const name = exportFileName(new Date(), effective.format);
      downloadBlob(result.blob, name);
      setSaved(`Saved ${name} · ${formatBytes(result.blob.size)}`);
      if (result.scale < effective.scale) {
        setMessage({
          text: `Exported at ${result.scale}× (${effective.scale}× would be larger than the browser allows).`,
          error: false,
        });
      }
    } finally {
      running.current = false;
      setExporting(false);
    }
  };

  // Copy as PNG (PRD EXP-5). No frame is yielded first: Safari needs write() inside the click
  // (copyPng saves text, starts the export and calls write() synchronously). Scale capped at 2x.
  const copy = async () => {
    if (running.current) return;
    running.current = true;
    setCopying(true);
    setMessage(null);
    setSaved(null);
    try {
      const requested = options.scale;
      const result = await copyPng(store, { ...effective, scale: requested }, exportPng);
      if ("error" in result) setMessage({ text: result.error, error: true });
      else setSaved(copiedMessage(requested, result.scale));
    } finally {
      running.current = false;
      setCopying(false);
    }
  };

  const close = () => {
    if (!running.current) onClose();
  };

  let sizeLine = "Nothing to export";
  if (size && "error" in size) sizeLine = size.error;
  else if (size) {
    sizeLine = `${size.width.toLocaleString("en-US")} × ${size.height.toLocaleString("en-US")} px`;
    if (effective.format === "png" && size.scale < effective.scale) {
      sizeLine += ` at ${size.scale}× (${effective.scale}× is too large)`;
    }
    if (effective.format === "svg" && svgBytes !== null) sizeLine += ` · ${formatBytes(svgBytes)}`;
  }

  const footer = (
    <>
      <button type="button" className={modalStyles.button} onClick={close} disabled={working}>
        Close
      </button>
      <button
        type="button"
        className={modalStyles.button}
        onClick={() => void copy()}
        disabled={working || !hasContent}
      >
        {copying ? "Copying..." : "Copy PNG"}
      </button>
      <button
        ref={exportRef}
        type="button"
        className={`${modalStyles.button} ${modalStyles.primary}`}
        onClick={() => void run()}
        disabled={working || !hasContent || (effective.format === "png" && tooLarge)}
      >
        {exporting ? "Exporting..." : `Export ${effective.format.toUpperCase()}`}
      </button>
    </>
  );

  return (
    <Modal
      title="Export image"
      onClose={close}
      initialFocusRef={exportRef}
      focusKey={working}
      busy={working}
      className={styles.dialog}
      footer={footer}
    >
      {hasContent && (
        <ExportPreview
          elements={elements}
          background={options.background}
          padding={options.padding}
          onSvgBytes={onSvgBytes}
        />
      )}
      <fieldset className={styles.controls} disabled={working || !hasContent}>
        <RadioGroup
          legend="Format"
          name="export-format"
          values={FORMATS}
          value={options.format}
          label={(value) => value.toUpperCase()}
          onChange={(value) => set("format", value)}
        />
        {options.format === "png" && (
          <RadioGroup
            legend="Scale"
            name="export-scale"
            values={SCALES}
            value={options.scale}
            label={(value) => `${value}×`}
            onChange={(value) => set("scale", value)}
          />
        )}
        <RadioGroup
          legend="Padding"
          name="export-padding"
          values={PADDING_PRESETS}
          value={options.padding}
          label={(value) => `${value} px`}
          onChange={(value) => set("padding", value)}
        />
        <label className={modalStyles.check}>
          <input
            type="checkbox"
            checked={options.background}
            onChange={(event) => set("background", event.target.checked)}
          />
          <span>Background</span>
        </label>
        {!options.background && (
          <p className={modalStyles.note}>Some apps show transparent areas as black or white.</p>
        )}
        <label className={modalStyles.check}>
          <input
            type="checkbox"
            checked={effective.selectionOnly}
            disabled={!hasSelection}
            onChange={(event) => set("selectionOnly", event.target.checked)}
          />
          <span>Selected elements only</span>
        </label>
      </fieldset>
      <div aria-live="polite" className={styles.status}>
        <p className={tooLarge ? modalStyles.error : styles.size}>{sizeLine}</p>
        {saved && <p className={styles.size}>{saved}</p>}
      </div>
      {message && (
        <p className={message.error ? modalStyles.error : modalStyles.note} role="alert">
          {message.text}
        </p>
      )}
    </Modal>
  );
}

interface RadioGroupProps<T extends string | number> {
  legend: string;
  name: string;
  values: readonly T[];
  value: T;
  label(value: T): string;
  onChange(value: T): void;
}

/** A labelled radio group (fieldset + legend), one radio per value. */
function RadioGroup<T extends string | number>({
  legend,
  name,
  values,
  value,
  label,
  onChange,
}: RadioGroupProps<T>) {
  return (
    <fieldset className={modalStyles.field}>
      <legend>{legend}</legend>
      <div className={modalStyles.choices} role="radiogroup" aria-label={legend}>
        {values.map((option) => (
          <label key={option} className={modalStyles.choice}>
            <input
              type="radio"
              name={name}
              checked={value === option}
              onChange={() => onChange(option)}
            />
            {label(option)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
