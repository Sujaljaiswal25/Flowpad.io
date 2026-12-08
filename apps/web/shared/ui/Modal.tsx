"use client";

import { useEffect, useId, useRef } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode, RefObject } from "react";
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
  /** Extra class for the dialog box (e.g. a wider dialog). */
  className?: string;
  /** Action buttons: outside the scrolling body, so they stay reachable on short windows. */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * A modal dialog over the editor (import, export). Focus starts inside and is trapped
 * there; Escape closes; keys never reach the canvas shortcuts behind it. The caller
 * returns focus to whatever opened it.
 */
export function Modal({
  title,
  onClose,
  initialFocusRef,
  focusKey,
  busy,
  className,
  footer,
  children,
}: ModalProps) {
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
    // A press on the backdrop must not move focus out of the dialog (to the page, where keys
    // would reach the canvas shortcuts).
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- mousedown only keeps focus in the dialog; the backdrop does nothing on click
    <div className={styles.backdrop} data-ui-overlay="" onMouseDown={keepFocus}>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the dialog's keydown is its focus trap and Escape */}
      <div
        ref={dialogRef}
        className={className ? `${styles.dialog} ${className}` : styles.dialog}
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
        <div className={styles.body}>{children}</div>
        {footer && <div className={styles.actions}>{footer}</div>}
      </div>
    </div>
  );
}

function keepFocus(event: MouseEvent<HTMLDivElement>) {
  if (event.target === event.currentTarget) event.preventDefault();
}
