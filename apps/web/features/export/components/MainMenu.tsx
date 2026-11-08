"use client";

import { IMAGE_MIME_TYPES, MAX_SCENE_ELEMENTS, serializeScene } from "@repo/common";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent, MouseEvent } from "react";
import {
  insertImageFiles,
  isTypingTarget,
  shortcutAction,
  selectHasContent,
  addOffset,
  readSceneFile,
  replaceViewport,
  type ImportMode,
  type ImportResult,
  useEditorStore,
  useEditorStoreApi,
  type Size,
} from "@/features/editor";
import { copiedMessage, copyPng } from "../lib/copy-png";
import { downloadBlob, exportFileName } from "../lib/download";
import { recallOptions } from "../lib/export-options";
import { exportPng } from "../lib/png";
import { ExportDialog } from "./ExportDialog";
import { ImportDialog } from "./ImportDialog";
import type { ImportState } from "./ImportDialog";
import styles from "./MainMenu.module.css";
import { StatusMessage } from "@/shared/ui/StatusMessage";
import type { Status } from "@/shared/ui/StatusMessage";
import { ThemeToggle } from "@/shared/ui/ThemeToggle";

const NOT_IMPORTED: Record<Exclude<ImportResult, "imported">, string> = {
  busy: "Finish the current action on the canvas first, then try again.",
  empty: "The file has no elements to import.",
  tooMany: `Adding these would go over ${MAX_SCENE_ELEMENTS.toLocaleString("en-US")} elements. Use Replace, or delete some first.`,
  readOnly: "You can only view this canvas.",
};

/**
 * Top-left main menu: save the scene as JSON and open a JSON file (PRD EXP-2, EXP-3).
 * Owns the file actions and their shortcuts (Ctrl/Cmd+S, Ctrl/Cmd+O), opens the export
 * dialog (PRD EXP-6: PNG or SVG with a live preview; no shortcut, see LLD 9) and copies the
 * scene or the selection as PNG (PRD EXP-5; Ctrl/Cmd+C still copies elements) and inserts
 * images (PRD ED-3, one or several files, one undo step). A viewer can save and export (by
 * design in v1) but not open a file or insert images (both items are hidden).
 */
export function MainMenu({ size }: { size: Size }) {
  const store = useEditorStoreApi();
  const canEdit = useEditorStore((state) => state.canEdit);
  const [open, setOpen] = useState(false);
  const [importState, setImportState] = useState<ImportState | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const hasContent = useEditorStore(selectHasContent);
  /** One copy at a time (double clicks). */
  const copying = useRef(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  /** Bumped on every pick and on close, so a late read of an old file is ignored. */
  const readId = useRef(0);
  const dialogOpen = importState !== null || exportOpen;

  const save = () => {
    setOpen(false);
    // Text being typed is saved first, so it is in the file.
    store.getState().endTextEdit();
    const file = serializeScene(store.getState().elements.values());
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    downloadBlob(blob, exportFileName(new Date(), "json"));
  };

  const pickFile = () => {
    setOpen(false);
    if (!store.getState().canEdit) return;
    store.getState().endTextEdit();
    inputRef.current?.click();
  };

  const pickImages = () => {
    setOpen(false);
    if (!store.getState().canEdit) return;
    // Text being typed is saved first; an open edit would make the insert wait.
    store.getState().endTextEdit();
    imageInputRef.current?.click();
  };

  const onImages = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // Cleared so picking the same files again fires change again.
    event.target.value = "";
    const message = await insertImageFiles(store, files, null);
    if (message) setStatus({ text: message, error: true });
  };

  const openExport = () => {
    setOpen(false);
    // Text being typed is saved first, so it is exported.
    store.getState().endTextEdit();
    setExportOpen(true);
  };

  // Copy as PNG: the selection (whole groups) if there is one, else everything, with the
  // session's scale (at most 2x), background and padding. copyPng calls write() inside this
  // click (Safari's user gesture), so nothing is awaited before it.
  const copyAsPng = async () => {
    setOpen(false);
    if (copying.current) return;
    copying.current = true;
    try {
      const { scale, background, padding } = recallOptions();
      const selectionOnly = store.getState().selectedIds.size > 0;
      const result = await copyPng(store, { scale, background, padding, selectionOnly }, exportPng);
      setStatus(
        "error" in result
          ? { text: result.error, error: true }
          : { text: copiedMessage(scale, result.scale), error: false },
      );
    } finally {
      copying.current = false;
    }
  };
  const dismissStatus = useCallback(() => setStatus(null), []);

  const closeExport = () => {
    setExportOpen(false);
    buttonRef.current?.focus();
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Cleared so picking the same file again fires change again.
    event.target.value = "";
    if (!file) return;
    const id = ++readId.current;
    setImportState({ status: "loading" });
    const result = await readSceneFile(file);
    if (id !== readId.current) return;
    setImportState(
      result.error
        ? { status: "error", message: result.error }
        : { status: "ready", elements: result.elements, dropped: result.dropped },
    );
  };

  const closeDialog = () => {
    readId.current++;
    setImportState(null);
    buttonRef.current?.focus();
  };

  const confirm = (mode: ImportMode) => {
    if (importState?.status !== "ready") return;
    const { elements } = importState;
    const { viewport, importScene, setViewport } = store.getState();
    const offset = mode === "add" ? addOffset(elements, viewport, size) : { x: 0, y: 0 };
    // Computed before the commit: the imported copies keep the file's coordinates.
    const view = mode === "replace" ? replaceViewport(elements, viewport, size) : null;
    const result = importScene(elements, mode, offset);
    if (result !== "imported") {
      setImportState({ ...importState, message: NOT_IMPORTED[result] });
      return;
    }
    if (view) setViewport(view);
    closeDialog();
  };

  // Ctrl/Cmd+S saves (also during a gesture: it saves what is committed); Ctrl/Cmd+O opens
  // the picker only when the canvas is idle. Neither acts while typing or with the dialog
  // open; preventDefault only when acting, so the browser keeps its own shortcut otherwise.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target) || dialogOpen || event.repeat) return;
      const action = shortcutAction(event);
      if (action?.type === "saveFile") {
        event.preventDefault();
        save();
      } else if (action?.type === "openFile" && !store.getState().canEdit) {
        store.getState().noteReadOnly();
      } else if (action?.type === "openFile" && !store.getState().isBusy()) {
        event.preventDefault();
        pickFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // The menu closes on a press outside it and on Escape.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <>
      <div ref={menuRef} className={styles.root} data-ui-overlay="">
        <button
          ref={buttonRef}
          type="button"
          className={styles.trigger}
          onMouseDown={noFocus}
          onClick={() => setOpen((value) => !value)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Main menu"
          title="Main menu"
        >
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path d="M3 5h12M3 9h12M3 13h12" stroke="currentColor" strokeWidth="1.6" />
          </svg>
        </button>
        {open && (
          <div className={styles.menu}>
            <div className={styles.items} role="menu" aria-label="Main menu">
              <button
                type="button"
                role="menuitem"
                className={styles.item}
                onMouseDown={noFocus}
                onClick={save}
              >
                Save to file (JSON)
                <span className={styles.key}>Ctrl/Cmd+S</span>
              </button>
              {canEdit && (
                <button
                  type="button"
                  role="menuitem"
                  className={styles.item}
                  onMouseDown={noFocus}
                  onClick={pickFile}
                >
                  Open file...
                  <span className={styles.key}>Ctrl/Cmd+O</span>
                </button>
              )}
              {canEdit && (
                <button
                  type="button"
                  role="menuitem"
                  className={styles.item}
                  onMouseDown={noFocus}
                  onClick={pickImages}
                >
                  Insert image...
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className={styles.item}
                onMouseDown={noFocus}
                onClick={openExport}
              >
                Export image...
              </button>
              <button
                type="button"
                role="menuitem"
                className={styles.item}
                onMouseDown={noFocus}
                onClick={() => void copyAsPng()}
                disabled={!hasContent}
              >
                Copy as PNG
              </button>
            </div>
            {/* TODO(U6.4): remove. Temporary theme toggles for testing U1.1; outside
              role="menu" because radios are not menu items. */}
            <div className={styles.themeRow}>
              <ThemeToggle variant="segmented" overlay />
              <ThemeToggle variant="icon" overlay />
            </div>
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          className={styles.input}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => void onFile(event)}
        />
        {canEdit && (
          <input
            ref={imageInputRef}
            type="file"
            accept={IMAGE_MIME_TYPES.join(",")}
            multiple
            className={styles.input}
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => void onImages(event)}
          />
        )}
      </div>
      <StatusMessage status={status} onDismiss={dismissStatus} />
      {exportOpen && <ExportDialog onClose={closeExport} />}
      {importState && (
        <ImportDialog
          state={importState}
          onReplace={() => confirm("replace")}
          onAdd={() => confirm("add")}
          onClose={closeDialog}
        />
      )}
    </>
  );
}

// Keep focus off the button so Space (pan) cannot press it again.
function noFocus(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}
