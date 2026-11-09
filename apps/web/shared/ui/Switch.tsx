"use client";

import type { ReactNode } from "react";
import { cx } from "./lib/overlay";
import styles from "./Switch.module.css";

interface SwitchProps {
  checked: boolean;
  onChange(checked: boolean): void;
  /** Visible label; the wrapping <label> names the switch. */
  label: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
  "data-preview"?: "hover" | "focus";
}

/** An on/off switch: a button with role="switch" and aria-checked. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  id,
  className,
  ...rest
}: SwitchProps) {
  return (
    <label className={cx(styles.row, disabled && styles.disabled, className)}>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        className={styles.track}
        data-preview={rest["data-preview"]}
        onClick={() => onChange(!checked)}
      >
        <span className={styles.thumb} aria-hidden="true" />
      </button>
      <span className={styles.label}>{label}</span>
    </label>
  );
}
