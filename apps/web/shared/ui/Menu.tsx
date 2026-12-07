"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { createPortal } from "react-dom";
import { floatingPosition, floatingSide, layoutSize } from "./lib/floating-position";
import { firstFocusable, lastFocusable, nextMenuIndex, nextRadioIndex } from "./lib/menu-nav";
import { runMenuSelection } from "./lib/menu-select";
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
  | { kind: "separator" }
  | {
      /**
       * A row of menuitemradio items in one role="group" (e.g. Light, System, Dark).
       * Choosing one calls onChange and keeps the menu open; ArrowLeft and ArrowRight move
       * within the row, ArrowDown and ArrowUp treat each option as a menu item.
       */
      kind: "radios";
      label: string;
      value: string;
      options: readonly { value: string; label: string; icon?: ReactNode }[];
      onChange(value: string): void;
    };

/** One focusable position in the menu: a whole entry, or one option of a radio row. */
type Slot = { entry: number; option: number; group: number | null; focusable: boolean };

function menuSlots(items: readonly MenuEntry[]): Slot[] {
  return items.flatMap((entry, index): Slot[] => {
    if (entry.kind === "radios") {
      return entry.options.map((_, option) => ({
        entry: index,
        option,
        group: index,
        focusable: true,
      }));
    }
    const focusable = entry.kind !== "separator" && !entry.disabled;
    return [{ entry: index, option: -1, group: null, focusable }];
  });
}

interface MenuProps {
  /** Accessible name of the menu (and of the trigger when iconOnly). */
  label: string;
  /** The trigger's content: text, or an icon with iconOnly. Not used in point mode. */
  trigger?: ReactNode;
  /**
   * Point mode (a context menu, U6.7): no trigger button. The menu is open exactly while `at`
   * is a point (viewport px, e.g. the right-click position) and closed while it is null; a new
   * point moves it. It takes focus on itself with no item highlighted (arrow keys, Home, End
   * and Escape work), is data-ui-overlay and keeps focus off items on a mouse press. Escape,
   * Tab, a press outside and choosing an item call `onClose`; the owner then decides where
   * focus goes (there is no trigger to return it to).
   */
  at?: { x: number; y: number } | null;
  onClose?: () => void;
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
  at,
  onClose,
  iconOnly = false,
  items,
  placement = "bottom-start",
  keepCanvasFocus: keepCanvasFocusProp = false,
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
  const [openState, setOpenState] = useState<FocusOnOpen | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number; side: "top" | "bottom" } | null>(
    null,
  );
  // Point mode: open while `at` is a point, always focusing the menu itself.
  const pointMode = at !== undefined;
  const open: FocusOnOpen | null = pointMode ? (at ? "menu" : null) : openState;
  const keepCanvasFocus = keepCanvasFocusProp || pointMode;
  const atX = at?.x;
  const atY = at?.y;

  const slots = menuSlots(items);
  const focusable = slots.map((slot) => slot.focusable);
  const groups = slots.map((slot) => slot.group);
  const slotOf = (entry: number, option = -1) =>
    slots.findIndex((slot) => slot.entry === entry && slot.option === option);

  const close = useCallback(
    (returnFocus: boolean) => {
      if (pointMode) {
        onClose?.();
        return;
      }
      setOpenState(null);
      setPos(null);
      if (returnFocus) triggerRef.current?.focus();
    },
    [pointMode, onClose],
  );

  // Measure the menu and place it next to the trigger (or at the point), flipped and clamped.
  const place = useCallback(() => {
    if (!menuRef.current) return;
    let anchor: { left: number; top: number; width: number; height: number };
    if (atX !== undefined && atY !== undefined) {
      anchor = { left: atX, top: atY, width: 0, height: 0 };
    } else if (triggerRef.current) {
      anchor = triggerRef.current.getBoundingClientRect();
    } else {
      return;
    }
    const box = layoutSize(menuRef.current);
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const next = floatingPosition(anchor, box, viewport, placement);
    const side = floatingSide(next.placement);
    setPos((prev) =>
      prev && prev.left === next.left && prev.top === next.top && prev.side === side
        ? prev
        : { left: next.left, top: next.top, side },
    );
  }, [placement, atX, atY]);

  // 1. Place before paint (first rendered with visibility: hidden, so it never flashes). A new
  // point (a second right-click) places it again.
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
    setOpenState(event.detail === 0 ? "first" : keepCanvasFocus ? "none" : "menu");
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpenState(event.key === "ArrowDown" ? "first" : "last");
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
    const next =
      nextRadioIndex(groups, focusable, current, event.key) ??
      nextMenuIndex(focusable, current, event.key);
    if (next === null) return;
    event.preventDefault();
    if (next !== -1) itemRefs.current[next]?.focus();
  };

  const select = (entry: MenuEntry) =>
    runMenuSelection({
      focusInMenu: menuRef.current?.contains(document.activeElement) ?? false,
      close,
      onSelect: entry.kind === "item" ? entry.onSelect : undefined,
    });

  const noFocus = keepCanvasFocus ? (event: MouseEvent) => event.preventDefault() : undefined;

  const menu = (
    <div
      ref={menuRef}
      id={menuId}
      role="menu"
      aria-labelledby={pointMode ? undefined : triggerId}
      aria-label={pointMode ? label : undefined}
      tabIndex={-1}
      className={styles.menu}
      data-side={pos?.side}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
      onKeyDown={onMenuKeyDown}
      {...(keepCanvasFocus ? { "data-ui-overlay": "" } : {})}
    >
      {items.map((entry, index) => {
        if (entry.kind === "separator") {
          return <div key={`sep-${index}`} role="separator" className={styles.separator} />;
        }
        if (entry.kind === "radios") {
          return (
            <div
              key={`radios-${index}`}
              role="group"
              aria-label={entry.label}
              className={styles.radioRow}
            >
              <span className={styles.radioLabel} aria-hidden="true">
                {entry.label}
              </span>
              <div className={styles.radios}>
                {entry.options.map((option, optionIndex) => (
                  <button
                    key={option.value}
                    ref={(el) => {
                      itemRefs.current[slotOf(index, optionIndex)] = el;
                    }}
                    type="button"
                    role="menuitemradio"
                    aria-checked={entry.value === option.value}
                    tabIndex={-1}
                    className={styles.radio}
                    onMouseDown={noFocus}
                    onClick={() => entry.onChange(option.value)}
                  >
                    {option.icon && (
                      <span className={styles.icon} aria-hidden="true">
                        {option.icon}
                      </span>
                    )}
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>
            </div>
          );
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
          itemRefs.current[slotOf(index)] = el;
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
      {!pointMode && (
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
      )}
      {hydrated && open && createPortal(menu, document.body)}
    </>
  );
}
