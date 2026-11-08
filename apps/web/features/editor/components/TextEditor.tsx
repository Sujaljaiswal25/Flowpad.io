"use client";

import { MAX_TEXT_LENGTH } from "@repo/common";
import type { CanvasElement, Viewport } from "@repo/common";
import { useEffect, useMemo, useRef } from "react";
import type { KeyboardEvent } from "react";
import { canHoldText, textEditorKey, textOverlayLayout } from "../lib/text-edit";
import { measureText } from "../lib/text-measure";
import { useEditorStore, useEditorStoreApi } from "../store/editor-store-context";
import { getCanvasTheme } from "@/shared/theme";
import { useRenderTheme } from "../lib/render-theme";
import { themeColor } from "../lib/theme-color";
import styles from "./TextEditor.module.css";
import { UI_OVERLAY_ATTRIBUTE } from "../hooks/use-draw-tool";
import { TEXT_EDITOR_ATTRIBUTE } from "../hooks/use-text-tool";

/**
 * The text editing overlay (LLD 8.7): an HTML textarea over the element, placed with the
 * viewport transform, with the element's font (size times the zoom), color and rotation.
 * Konva has no text input of its own. Enter inserts a newline; Escape, Ctrl/Cmd+Enter and
 * blur save. It follows pan and zoom while open.
 */
export function TextEditor() {
  const edit = useEditorStore((state) => state.textEdit);
  const stored = useEditorStore((state) =>
    state.textEdit && !state.textEdit.isNew ? state.elements.get(state.textEdit.id) : undefined,
  );
  const viewport = useEditorStore((state) => state.viewport);
  if (!edit) return null;
  // The stored element, so style changes made while typing show at once.
  const element = stored && canHoldText(stored) ? stored : edit.element;
  if (!canHoldText(element)) return null;
  return <TextArea key={edit.id} element={element} text={edit.text} viewport={viewport} />;
}

function TextArea({
  element,
  text,
  viewport,
}: {
  element: Extract<CanvasElement, { type: "text" | "rectangle" | "diamond" | "ellipse" | "arrow" }>;
  text: string;
  viewport: Viewport;
}) {
  const store = useEditorStoreApi();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Same colors as the Konva text it replaces while editing (rule U2: mapped, never stored).
  const theme = useRenderTheme();
  const layout = useMemo(
    () => textOverlayLayout(element, text, viewport, measureText),
    [element, text, viewport],
  );

  // Focus once, with the caret at the end of existing text.
  useEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    textarea.focus({ preventScroll: true });
    const end = textarea.value.length;
    textarea.setSelectionRange(end, end);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (textEditorKey(event.nativeEvent) !== "save") return;
    event.preventDefault();
    // The canvas shortcuts must not see this Escape (it would clear the selection).
    event.stopPropagation();
    store.getState().endTextEdit();
  };

  const attributes = { [UI_OVERLAY_ATTRIBUTE]: "", [TEXT_EDITOR_ATTRIBUTE]: "" };
  const color = themeColor(layout.color, theme);
  return (
    <textarea
      ref={ref}
      {...attributes}
      className={styles.editor}
      aria-label="Edit text"
      value={text}
      maxLength={MAX_TEXT_LENGTH}
      wrap={layout.wrap ? "soft" : "off"}
      spellCheck={false}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      onChange={(event) => store.getState().updateTextEdit(event.target.value)}
      onKeyDown={onKeyDown}
      // A second save (after Escape) does nothing: the store ignores it.
      onBlur={() => store.getState().endTextEdit()}
      style={{
        left: layout.left,
        top: layout.top,
        width: layout.width,
        height: layout.height,
        transform: layout.rotation ? `rotate(${layout.rotation}rad)` : undefined,
        transformOrigin: `${layout.originX}px ${layout.originY}px`,
        fontSize: layout.fontSize,
        fontFamily: layout.fontFamily,
        lineHeight: layout.lineHeight,
        color,
        caretColor: color,
        opacity: layout.opacity,
        textAlign: layout.textAlign,
        whiteSpace: layout.wrap ? "pre-wrap" : "pre",
        overflowWrap: layout.wrap ? "break-word" : "normal",
        background: layout.background ? getCanvasTheme(theme).arrowLabelBackground : "transparent",
      }}
    />
  );
}
