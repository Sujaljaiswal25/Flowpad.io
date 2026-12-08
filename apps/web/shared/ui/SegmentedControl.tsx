"use client";

import { useId } from "react";
import type { MouseEvent, ReactNode } from "react";
import { cx } from "./lib/overlay";
import styles from "./SegmentedControl.module.css";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
  /** Shows only the icon; the label stays as the radio's (visually hidden) name. */
  iconOnly?: boolean;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  /** Name of the group (aria-label of the radiogroup). */
  label: string;
  // T comes from value only; options and onChange are checked against it.
  options: readonly SegmentOption<NoInfer<T>>[];
  /** null: nothing checked (e.g. "Mixed" in the style panel). */
  value: T | null;
  onChange(value: NoInfer<T>): void;
  disabled?: boolean;
  size?: "sm" | "md";
  /** Over the canvas: data-ui-overlay, and a mouse click does not keep focus. */
  keepCanvasFocus?: boolean;
  className?: string;
}

/**
 * One choice out of a few: native radios in a radiogroup, so arrow keys, Tab and form
 * semantics come from the browser.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  size = "md",
  keepCanvasFocus = false,
  className,
}: SegmentedControlProps<T>) {
  const name = useId();

  // A label click focuses its radio even when mousedown is prevented; over the canvas,
  // cancel the label activation and pick directly. Keyboard (detail 0) stays native.
  const pickWithoutFocus = (event: MouseEvent, option: SegmentOption<T>) => {
    if (event.detail === 0 || disabled || option.disabled) return;
    event.preventDefault();
    onChange(option.value);
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-disabled={disabled || undefined}
      className={cx(styles.group, styles[size], className)}
      {...(keepCanvasFocus ? { "data-ui-overlay": "" } : {})}
    >
      {options.map((option) => (
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- the label wraps a native radio that handles the keyboard; the label click only skips focusing it over the canvas
        <label
          key={option.value}
          className={cx(styles.option, option.iconOnly && styles.iconOnly)}
          title={option.iconOnly ? option.label : undefined}
          onMouseDown={keepCanvasFocus ? (event) => event.preventDefault() : undefined}
          onClick={keepCanvasFocus ? (event) => pickWithoutFocus(event, option) : undefined}
        >
          <input
            type="radio"
            className={styles.radio}
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={disabled || option.disabled}
            onChange={() => onChange(option.value)}
          />
          {option.icon && (
            <span className={styles.icon} aria-hidden="true">
              {option.icon}
            </span>
          )}
          <span className={option.iconOnly ? styles.visuallyHidden : styles.text}>
            {option.label}
          </span>
        </label>
      ))}
    </div>
  );
}
