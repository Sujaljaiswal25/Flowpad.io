"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { ariaKeyShortcuts } from "./lib/aria-keys";
import { cx, overlayProps } from "./lib/overlay";
import { Tooltip } from "./Tooltip";
import styles from "./IconButton.module.css";

interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-label" | "children" | "type"
> {
  /** Required: an icon-only button has no other name (rule U5). */
  "aria-label": string;
  icon: ReactNode;
  size?: "sm" | "md" | "lg";
  variant?: "ghost" | "secondary";
  /** Toggle buttons: sets aria-pressed (leave undefined for plain buttons). */
  pressed?: boolean;
  /** true shows the aria-label as a tooltip; a string shows that text instead. */
  tooltip?: boolean | string;
  /** Keys for the tooltip hint, from SHORTCUTS; also aria-keyshortcuts when valid. */
  shortcut?: readonly string[];
  tooltipPlacement?: "top" | "bottom";
  /** Over the canvas: data-ui-overlay, and a mouse press does not take focus. */
  keepCanvasFocus?: boolean;
  type?: "button" | "submit";
}

export function IconButton({
  "aria-label": label,
  icon,
  size = "md",
  variant = "ghost",
  pressed,
  tooltip,
  shortcut,
  tooltipPlacement = "top",
  keepCanvasFocus = false,
  className,
  type = "button",
  onMouseDown,
  ...rest
}: IconButtonProps) {
  const tip = tooltip === true ? label : tooltip || null;
  const button = (
    <button
      {...rest}
      type={type}
      className={cx(styles.button, styles[size], styles[variant], className)}
      aria-label={label}
      aria-pressed={pressed}
      aria-keyshortcuts={ariaKeyShortcuts(shortcut)}
      // With a tooltip, the Tooltip adds the overlay props to this button.
      {...(tip ? (onMouseDown ? { onMouseDown } : {}) : overlayProps(keepCanvasFocus, onMouseDown))}
    >
      <span className={styles.icon} aria-hidden="true">
        {icon}
      </span>
    </button>
  );
  if (!tip) return button;
  return (
    <Tooltip
      content={tip}
      shortcut={shortcut}
      placement={tooltipPlacement}
      labelOnly={tip === label}
      keepCanvasFocus={keepCanvasFocus}
    >
      {button}
    </Tooltip>
  );
}
