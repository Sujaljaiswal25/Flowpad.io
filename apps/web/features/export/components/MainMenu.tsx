"use client";

import { IMAGE_MIME_TYPES, MAX_SCENE_ELEMENTS, serializeScene } from "@repo/common";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import {
  Copy,
  Download,
  FileImage,
  FolderOpen,
  ImagePlus,
  Keyboard,
  LogIn,
  Menu as MenuIcon,
  UserPlus,
} from "lucide-react";
import {
  insertImageFiles,
  isTypingTarget,
  shortcutAction,
  selectHasContent,
  shortcutKeysFor,
  addOffset,
  readSceneFile,
  replaceViewport,
  type HelpOpener,
  type ImportMode,
  type ImportResult,
  useEditorStore,
  useEditorStoreApi,
  type Size,
} from "@/features/editor";
import { copiedMessage, copyPng } from "../lib/copy-png";
import { downloadBlob, exportFileName } from "../lib/download";
import { recallOptions } from "../lib/export-options";
import { mainMenuEntries } from "../lib/main-menu-entries";
import { exportPng } from "../lib/png";
import { ExportDialog } from "./ExportDialog";
import { ImportDialog } from "./ImportDialog";
import type { ImportState } from "./ImportDialog";
import styles from "./MainMenu.module.css";
import { StatusMessage } from "@/shared/ui/StatusMessage";
import type { Status } from "@/shared/ui/StatusMessage";
import { Menu, type MenuEntry } from "@/shared/ui/Menu";
import { themeMenuEntry } from "@/shared/ui/theme-menu-entry";
import { useTheme } from "@/shared/ui/ThemeProvider";

/** The signed-in part of the main menu; null (the default) shows Sign in and Sign up. */
export type MainMenuAccount = readonly MenuEntry[] | null;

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
 *
 * Built on the Menu primitive (U6.4, entries in mainMenuEntries): actions run in the click,
 * a mouse close leaves focus on the canvas, a keyboard close returns it to the button. Below
 * the file actions: the Theme row, then the account part (signed in) or Sign in / Sign up.
 */
export function MainMenu({
  size,
  account = null,
  onShowShortcuts,
}: {
  size: Size;
  /** Signed-in account entries (Back to dashboard, Settings, Sign out); null on /draw. */
  account?: MainMenuAccount;
  /** Opens the keyboard shortcuts dialog (owned by the editor body, shared with ? and the button). */
  onShowShortcuts(opener: HelpOpener): void;
}) {
  const store = useEditorStoreApi();
  const canEdit = useEditorStore((state) => state.canEdit);
  const { preference, setPreference } = useTheme();
  const [importState, setImportState] = useState<ImportState | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const hasContent = useEditorStore(selectHasContent);
  /** One copy at a time (double clicks). */
  const [copying, setCopying] = useState(false);
  // Held in state (callback refs), so the menu entries built during render read no refs.
  const [fileInput, setFileInput] = useState<HTMLInputElement | null>(null);
  const [imageInput, setImageInput] = useState<HTMLInputElement | null>(null);
  /** Bumped on every pick and on close, so a late read of an old file is ignored. */
  const readId = useRef(0);
  const dialogOpen = importState !== null || exportOpen;

  const save = () => {
    // Text being typed is saved first, so it is in the file.
    store.getState().endTextEdit();
    const file = serializeScene(store.getState().elements.values());
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    downloadBlob(blob, exportFileName(new Date(), "json"));
  };

  const pickFile = () => {
    if (!store.getState().canEdit) return;
    store.getState().endTextEdit();
    fileInput?.click();
  };

  const pickImages = () => {
    if (!store.getState().canEdit) return;
    // Text being typed is saved first; an open edit would make the insert wait.
    store.getState().endTextEdit();
    imageInput?.click();
  };

  const onImages = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    // Cleared so picking the same files again fires change again.
    event.target.value = "";
    const message = await insertImageFiles(store, files, null);
    if (message) setStatus({ text: message, error: true });
  };

  const openExport = () => {
    // Text being typed is saved first, so it is exported.
    store.getState().endTextEdit();
    setExportOpen(true);
  };

  // Copy as PNG: the selection (whole groups) if there is one, else everything, with the
  // session's scale (at most 2x), background and padding. copyPng calls write() inside this
  // click (Safari's user gesture), so nothing is awaited before it.
  const copyAsPng = async () => {
    if (copying) return;
    setCopying(true);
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
      setCopying(false);
    }
  };
  // The menu returns focus to its button when it was used by keyboard (runMenuSelection), and
  // leaves it on the canvas after a mouse click: that tells which one opened the dialog.
  const showShortcuts = () => {
    const trigger = mainMenuTrigger();
    onShowShortcuts({
      keyboard: !!trigger && document.activeElement === trigger,
      element: trigger,
    });
  };
  const dismissStatus = useCallback(() => setStatus(null), []);

  const closeExport = () => {
    setExportOpen(false);
    focusMainMenuTrigger();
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
    focusMainMenuTrigger();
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

  const items = mainMenuEntries({
    canEdit,
    hasContent,
    theme: themeMenuEntry(preference, setPreference),
    account,
    shortcuts: {
      save: shortcutKeysFor({ type: "saveFile" }),
      open: shortcutKeysFor({ type: "openFile" }),
      help: shortcutKeysFor({ type: "help" }),
    },
    actions: {
      openFile: pickFile,
      insertImage: pickImages,
      saveFile: save,
      exportImage: openExport,
      copyPng: () => void copyAsPng(),
      showShortcuts,
      saveOpenText: () => store.getState().endTextEdit(),
    },
    icons: {
      open: <FolderOpen size={16} />,
      image: <ImagePlus size={16} />,
      save: <Download size={16} />,
      export: <FileImage size={16} />,
      copy: <Copy size={16} />,
      shortcuts: <Keyboard size={16} />,
      signIn: <LogIn size={16} />,
      signUp: <UserPlus size={16} />,
    },
  });

  return (
    <>
      <div className={styles.root} data-ui-overlay="" {...{ [MAIN_MENU_ATTRIBUTE]: "" }}>
        <Menu
          label="Main menu"
          iconOnly
          keepCanvasFocus
          trigger={<MenuIcon size={18} aria-hidden="true" />}
          triggerClassName={styles.trigger}
          items={items}
        />
        {/* The file inputs live outside the menu content, which unmounts when it closes:
            Open file and Insert image call click() on them inside the menu click. */}
        <input
          ref={setFileInput}
          type="file"
          accept=".json,application/json"
          className={styles.input}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => void onFile(event)}
        />
        {canEdit && (
          <input
            ref={setImageInput}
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

/** Marks the main menu, so other overlays can return focus to its trigger. */
const MAIN_MENU_ATTRIBUTE = "data-main-menu";

function mainMenuTrigger(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(
    `[${MAIN_MENU_ATTRIBUTE}] button[aria-haspopup="menu"]`,
  );
}

/** Focuses the main menu button (after a dialog opened from the menu closes). */
export function focusMainMenuTrigger(): void {
  mainMenuTrigger()?.focus();
}
