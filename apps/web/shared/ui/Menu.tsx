"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { floatingPosition } from "./lib/floating-position";
import { firstFocusable, lastFocusable, nextMenuIndex } from "./lib/menu-nav";
import { cx, overlayProps } from "./lib/overlay";
import { useHydrated } from "./lib/use-hydrated";
import { KbdCombo } from "./Kbd";
import styles from "./Menu.module.css";

export type MenuPlacement = "bottom-start" | "bottom-end" | "top-start" | "top-end";

interface ItemBase {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}
export type MenuEntry =
  | (ItemBase & {
      kind: "item";
      onSelect(): void;
      /** Keys shown on the right (from SHORTCUTS); also set as aria-keyshortcuts. */
      shortcut?: readonly string[];
    })
  | (ItemBase & { kind: "link"; href: string })
  | { kind: "separator" };

interface MenuProps {
  /** Accessible name of the menu (and of the trigger when iconOnly). */
  label: string;
  /** The trigger's content: text, or an icon with iconOnly. */
  trigger: ReactNode;
  iconOnly?: boolean;
  items: readonly MenuEntry[];
  placement?: MenuPlacement;
  /** Over the canvas: data-ui-overlay; a mouse press never takes focus from the canvas. */
  keepCanvasFocus?: boolean;
  disabled?: boolean;
  triggerClassName?: string;
  "data-preview"?: "hover" | "focus";
}

type FocusOnOpen = "first" | "last" | "menu" | "none";

/**
 * A button that opens a menu (role="menu"): arrow keys, Home and End move between items
 * (separators and disabled items are skipped), Escape and Tab close and return focus to
 * the button, a press outside closes. Rendered in a portal with fixed positioning that
 * flips and clamps, so it is never clipped near the screen edges, and follows its trigger
 * on scroll and resize.
 */
export function Menu({
  label,
  trigger,
  iconOnly = false,
  items,
  placement = "bottom-start",
  keepCanvasFocus = false,
  disabled = false,
  triggerClassName,
  ...rest
}: MenuProps) {
  const menuId = useId();
  const triggerId = useId();
  const hydrated = useHydrated();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const [open, setOpen] = useState<FocusOnOpen | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const focusable = items.map((item) => item.kind !== "separator" && !item.disabled);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(null);
    setPos(null);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  // Measure the menu and place it next to the trigger (flipped and clamped).
  const place = useCallback(() => {
    if (!triggerRef.current || !menuRef.current) return;
    const anchor = triggerRef.current.getBoundingClientRect();
    const box = menuRef.current.getBoundingClientRect();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const next = floatingPosition(anchor, box, viewport, placement);
    setPos((prev) =>
      prev && prev.left === next.left && prev.top === next.top
        ? prev
        : { left: next.left, top: next.top },
    );
  }, [placement]);

  // 1. Place before paint (first rendered with visibility: hidden, so it never flashes).
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // 2. Move focus once the menu is visible (a visibility: hidden element cannot take focus).
  const placed = pos !== null;
  useLayoutEffect(() => {
    if (!open || !placed || !menuRef.current) return;
    if (open === "first") itemRefs.current[firstFocusable(focusable)]?.focus();
    else if (open === "last") itemRefs.current[lastFocusable(focusable)]?.focus();
    else if (open === "menu") menuRef.current.focus();
    // focusable is derived from items; focus moves only when the menu opens and is placed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, placed]);

  // A press outside closes the menu (focus stays where the user put it). A scroll or resize
  // re-places it next to its trigger: closing there would also close it on a scroll event
  // that was already queued when it opened (a scroll that ends just after the click).
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      close(false);
    };
    let frame = 0;
    const replace = (event: Event) => {
      if (event.type === "scroll" && menuRef.current?.contains(event.target as Node)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    // Opened by mouse with keepCanvasFocus, focus is still outside the menu: Escape closes
    // it here, and only closes it (the canvas does not also act on that Escape).
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || menuRef.current?.contains(document.activeElement)) return;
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

  const onTriggerClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (open) {
      close(false);
      return;
    }
    // Keyboard activation (Enter, Space: detail 0) focuses the first item; a mouse click
    // focuses the menu so arrows work, unless the canvas must keep focus.
    setOpen(event.detail === 0 ? "first" : keepCanvasFocus ? "none" : "menu");
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(event.key === "ArrowDown" ? "first" : "last");
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Keys in the menu never reach the canvas shortcuts.
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close(true);
      return;
    }
    const current = itemRefs.current.findIndex((el) => el === document.activeElement);
    const next = nextMenuIndex(focusable, current, event.key);
    if (next === null) return;
    event.preventDefault();
    if (next !== -1) itemRefs.current[next]?.focus();
  };

  const select = (entry: MenuEntry) => {
    const hadFocus = menuRef.current?.contains(document.activeElement) ?? false;
    close(hadFocus);
    if (entry.kind === "item") entry.onSelect();
  };

  const noFocus = keepCanvasFocus ? (event: MouseEvent) => event.preventDefault() : undefined;

  const menu = (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-labelledby={triggerId}
      tabIndex={-1}
      className={styles.menu}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
      onKeyDown={onMenuKeyDown}
      {...(keepCanvasFocus ? { "data-ui-overlay": "" } : {})}
    >
      {items.map((entry, index) => {
        if (entry.kind === "separator") {
          return <div key={`sep-${index}`} role="separator" className={styles.separator} />;
        }
        const className = cx(styles.item, entry.danger && styles.danger);
        const content = (
          <>
            <span className={styles.icon} aria-hidden="true">
              {entry.icon}
            </span>
            <span className={styles.label}>{entry.label}</span>
            {entry.kind === "item" && entry.shortcut && (
              <KbdCombo keys={entry.shortcut} className={styles.shortcut} />
            )}
          </>
        );
        const ref = (el: HTMLElement | null) => {
          itemRefs.current[index] = el;
        };
        if (entry.kind === "link") {
          return (
            <Link
              key={`${entry.label}-${index}`}
              ref={ref}
              href={entry.href}
              role="menuitem"
              tabIndex={-1}
              className={className}
              aria-disabled={entry.disabled || undefined}
              onMouseDown={noFocus}
              onClick={(event) => {
                if (entry.disabled) {
                  event.preventDefault();
                  return;
                }
                select(entry);
              }}
            >
              {content}
            </Link>
          );
        }
        return (
          <button
            key={`${entry.label}-${index}`}
            ref={ref}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={className}
            disabled={entry.disabled}
            aria-keyshortcuts={entry.shortcut?.length ? entry.shortcut.join("+") : undefined}
            onMouseDown={noFocus}
            onClick={() => select(entry)}
          >
            {content}
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={cx(styles.trigger, iconOnly && styles.iconOnly, triggerClassName)}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? menuId : undefined}
        aria-label={iconOnly ? label : undefined}
        disabled={disabled}
        data-preview={rest["data-preview"]}
        onClick={onTriggerClick}
        onKeyDown={onTriggerKeyDown}
        {...overlayProps(keepCanvasFocus)}
      >
        {trigger}
      </button>
      {hydrated && open && createPortal(menu, document.body)}
    </>
  );
}
