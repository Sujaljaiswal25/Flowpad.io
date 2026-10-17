"use client";

import { useEffect, useId, useRef } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import styles from "./Modal.module.css";

const FOCUSABLE = "button:not(:disabled), input:not(:disabled), select:not(:disabled)";

interface ModalProps {
  title: string;
  /** Escape and the close buttons call this. */
  onClose(): void;
  /**
   * Focused when the dialog opens and whenever `focusKey` changes; else the first enabled
   * control, else the dialog itself.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
  focusKey?: unknown;
  busy?: boolean;
  children: ReactNode;
}

/**
 * A modal dialog over the editor (import, export). Focus starts inside and is trapped
 * there; Escape closes; keys never reach the canvas shortcuts behind it. The caller
 * returns focus to whatever opened it.
 */
export function Modal({ title, onClose, initialFocusRef, focusKey, busy, children }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    // A disabled control cannot hold focus; then the dialog itself keeps it, so keys never
    // fall through to the canvas.
    const preferred = initialFocusRef?.current;
    const usable = preferred && !preferred.matches(":disabled") ? preferred : null;
    const target = usable ?? dialogRef.current?.querySelector<HTMLElement>(FOCUSABLE);
    (target ?? dialogRef.current)?.focus();
  }, [initialFocusRef, focusKey]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Canvas shortcuts (tools, Delete, Escape, ...) must not act behind the dialog.
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const active = document.activeElement;
    const inside = dialogRef.current.contains(active);
    if (event.shiftKey && (active === first || !inside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !inside)) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className={styles.backdrop} data-ui-overlay="">
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        tabIndex={-1}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}
