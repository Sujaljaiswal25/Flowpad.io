"use client";

import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type {
  FocusEvent,
  KeyboardEvent,
  MouseEvent,
  PointerEvent,
  ReactElement,
  ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { floatingPosition, floatingSide, layoutSize } from "./lib/floating-position";
import { overlayProps } from "./lib/overlay";
import { useHydrated } from "./lib/use-hydrated";
import { KbdCombo } from "./Kbd";
import styles from "./Tooltip.module.css";

export const TOOLTIP_DELAY_MS = 500;

interface TriggerProps {
  "aria-describedby"?: string;
  onMouseDown?: (event: MouseEvent<HTMLElement>) => void;
}

interface TooltipProps {
  content: ReactNode;
  /** Keys shown with Kbd ("Ctrl", "Z"); taken from SHORTCUTS by the caller, never retyped. */
  shortcut?: readonly string[];
  placement?: "top" | "bottom";
  /**
   * The tooltip only repeats the trigger's accessible name (an icon button's aria-label):
   * it is not linked with aria-describedby, so screen readers do not read it twice.
   */
  labelOnly?: boolean;
  /** Over the canvas: the trigger gets data-ui-overlay and keeps focus off on mouse press. */
  keepCanvasFocus?: boolean;
  /** One focusable element that accepts aria-describedby (a button, a link). */
  children: ReactElement<TriggerProps>;
}

/**
 * A hint on hover (after 500 ms) or keyboard focus. Never on touch, never focusable, never
 * clickable (pointer-events: none); Escape, blur, leaving or pressing hides it. Rendered in
 * a portal with fixed positioning, flipped and clamped so it is never clipped.
 */
export function Tooltip({
  content,
  shortcut,
  placement = "top",
  labelOnly = false,
  keepCanvasFocus = false,
  children,
}: TooltipProps) {
  const id = useId();
  const hydrated = useHydrated();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const touched = useRef(false);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; side: "top" | "bottom" } | null>(
    null,
  );

  const hide = useCallback(() => {
    clearTimeout(timer.current);
    setPending(false);
    setOpen(false);
    setPos(null);
  }, []);
  const showSoon = () => {
    clearTimeout(timer.current);
    setPending(true);
    timer.current = setTimeout(() => {
      setPending(false);
      setOpen(true);
    }, TOOLTIP_DELAY_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // While shown or about to show: Escape anywhere and any press (a canvas gesture starting,
  // a click elsewhere) hide it, so it never stays stuck over the canvas.
  useEffect(() => {
    if (!open && !pending) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", hide, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", hide, true);
    };
  }, [open, pending, hide]);

  // Fixed position: a scroll would leave it floating away from its trigger, so hide it.
  useEffect(() => {
    if (!open) return;
    window.addEventListener("scroll", hide, true);
    return () => window.removeEventListener("scroll", hide, true);
  }, [open, hide]);

  useLayoutEffect(() => {
    if (!open || !anchorRef.current || !tipRef.current) return;
    const anchor = anchorRef.current.getBoundingClientRect();
    const tip = layoutSize(tipRef.current);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const next = floatingPosition(anchor, tip, viewport, placement);
    setPos({ left: next.left, top: next.top, side: floatingSide(next.placement) });
  }, [open, placement]);

  const onPointerEnter = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    showSoon();
  };
  const onPointerDown = (event: PointerEvent) => {
    touched.current = event.pointerType === "touch";
    hide();
  };
  const onFocus = (event: FocusEvent) => {
    // Keyboard focus only: a mouse click or a tap that focuses the trigger shows nothing.
    if (touched.current || !(event.target as Element).matches(":focus-visible")) return;
    showSoon();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };

  const trigger = cloneElement(children, {
    ...(labelOnly
      ? {}
      : {
          "aria-describedby":
            [children.props["aria-describedby"], id].filter(Boolean).join(" ") || undefined,
        }),
    ...overlayProps<HTMLElement>(keepCanvasFocus, children.props.onMouseDown),
  });

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- events bubble from the trigger inside (the real control); the wrapper only watches them to show or hide the tip
    <span
      ref={anchorRef}
      className={styles.anchor}
      onPointerEnter={onPointerEnter}
      onPointerLeave={hide}
      onPointerDown={onPointerDown}
      onFocus={onFocus}
      onBlur={hide}
      onKeyDown={onKeyDown}
      onClick={hide}
    >
      {trigger}
      {hydrated &&
        createPortal(
          <div
            ref={tipRef}
            id={id}
            role="tooltip"
            className={styles.tooltip}
            data-side={pos?.side}
            hidden={!open}
            aria-hidden={labelOnly ? true : undefined}
            style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
          >
            <span>{content}</span>
            {shortcut && shortcut.length > 0 && <KbdCombo keys={shortcut} />}
          </div>,
          document.body,
        )}
    </span>
  );
}
