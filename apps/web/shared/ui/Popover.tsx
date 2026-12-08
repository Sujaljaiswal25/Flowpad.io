"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { floatingPosition, floatingSide, layoutSize } from "./lib/floating-position";
import type { FloatingPlacement } from "./lib/floating-position";
import { cx, overlayProps } from "./lib/overlay";
import { useHydrated } from "./lib/use-hydrated";
import styles from "./Popover.module.css";

const FOCUSABLE =
  'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

interface PopoverProps {
  /** Name of the dialog (aria-label). */
  label: string;
  /** Content of the trigger button. */
  trigger: ReactNode;
  /** aria-label of the trigger, required when the trigger shows only an icon. */
  triggerLabel?: string;
  triggerClassName?: string;
  /** Shown as the trigger's native tooltip. */
  triggerTitle?: string;
  placement?: Extract<FloatingPlacement, "bottom-start" | "bottom-end" | "top-start" | "top-end">;
  /** Over the canvas: a mouse press on the trigger does not take focus. */
  keepCanvasFocus?: boolean;
  disabled?: boolean;
  className?: string;
  /** The content; `close()` closes the popover and returns focus to the trigger. */
  children: (close: () => void) => ReactNode;
  "data-preview"?: "hover" | "focus";
}

/**
 * A button that opens a small non-modal dialog (role="dialog"): focus moves into it,
 * Escape or a press outside closes it, Escape and a close from inside return focus to the
 * trigger. Keys pressed inside never reach the canvas shortcuts. Rendered in a portal with
 * fixed positioning (flips and clamps, follows the trigger on scroll and resize) and always
 * carries data-ui-overlay. Its content is a normal form: nothing prevents mousedown in it.
 */
export function Popover({
  label,
  trigger,
  triggerLabel,
  triggerClassName,
  triggerTitle,
  placement = "bottom-start",
  keepCanvasFocus = false,
  disabled = false,
  className,
  children,
  ...rest
}: PopoverProps) {
  const dialogId = useId();
  const hydrated = useHydrated();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; side: "top" | "bottom" } | null>(
    null,
  );

  // Focus goes back to the trigger in an effect, so close() itself touches no ref and can be
  // handed to the content during render.
  const [focusRequests, setFocusRequests] = useState(0);
  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setPos(null);
    if (returnFocus) setFocusRequests((count) => count + 1);
  }, []);
  useEffect(() => {
    if (focusRequests > 0) triggerRef.current?.focus();
  }, [focusRequests]);
  const closeFromContent = useCallback(() => close(true), [close]);

  const place = useCallback(() => {
    if (!triggerRef.current || !dialogRef.current) return;
    const anchor = triggerRef.current.getBoundingClientRect();
    const box = layoutSize(dialogRef.current);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const next = floatingPosition(anchor, box, viewport, placement);
    const side = floatingSide(next.placement);
    setPos((prev) =>
      prev && prev.left === next.left && prev.top === next.top && prev.side === side
        ? prev
        : { left: next.left, top: next.top, side },
    );
  }, [placement]);

  // Placed before paint (first rendered hidden), then focus moves in once it is visible.
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);
  const placed = pos !== null;
  useLayoutEffect(() => {
    if (!open || !placed || !dialogRef.current) return;
    const first = dialogRef.current.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? dialogRef.current).focus();
  }, [open, placed]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || dialogRef.current?.contains(target)) return;
      close(false);
    };
    let frame = 0;
    const replace = (event: Event) => {
      if (event.type === "scroll" && dialogRef.current?.contains(event.target as Node)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    // Focus outside the dialog (e.g. back on the trigger): Escape still only closes it.
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || dialogRef.current?.contains(document.activeElement)) return;
      event.preventDefault();
      event.stopPropagation();
      close(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", replace, true);
    window.addEventListener("resize", replace);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", replace, true);
      window.removeEventListener("resize", replace);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, close, place]);

  const onDialogKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Keys typed in the popover never reach the canvas shortcuts (window listeners).
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    }
  };

  const dialog = (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the dialog's keydown handles Escape and keeps keys from the canvas shortcuts
    <div
      ref={dialogRef}
      id={dialogId}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={cx(styles.popover, className)}
      data-side={pos?.side}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
      onKeyDown={onDialogKeyDown}
      data-ui-overlay=""
    >
      {children(closeFromContent)}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={cx(styles.trigger, triggerClassName)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? dialogId : undefined}
        aria-label={triggerLabel}
        title={triggerTitle}
        disabled={disabled}
        data-preview={rest["data-preview"]}
        onClick={() => (open ? close(false) : setOpen(true))}
        {...overlayProps(keepCanvasFocus)}
      >
        {trigger}
      </button>
      {hydrated && open && createPortal(dialog, document.body)}
    </>
  );
}
