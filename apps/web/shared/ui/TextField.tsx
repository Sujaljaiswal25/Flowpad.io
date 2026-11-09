"use client";

import type { InputHTMLAttributes, ReactNode, Ref } from "react";
import { cx } from "./lib/overlay";
import styles from "./TextField.module.css";

interface TextFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "value" | "onChange" | "children"
> {
  id: string;
  label: string;
  value: string;
  onChange(value: string): void;
  /** Shown under the input while there is no error. */
  hint?: string;
  error?: string;
  /** A control inside the right edge of the input (e.g. a password Show/Hide button). */
  trailing?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
  className?: string;
}

/**
 * A labelled input. The hint or the error is linked with aria-describedby (only the one
 * that is shown), and an error sets aria-invalid.
 */
export function TextField({
  id,
  label,
  value,
  onChange,
  hint,
  error,
  trailing,
  inputRef,
  className,
  "aria-describedby": extraDescribedBy,
  ...input
}: TextFieldProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [extraDescribedBy, error ? errorId : hint ? hintId : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={cx(styles.field, className)}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      <div className={styles.wrap}>
        <input
          {...input}
          ref={inputRef}
          id={id}
          value={value}
          className={cx(styles.control, trailing != null && styles.withTrailing)}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
        />
        {trailing != null && <div className={styles.trailing}>{trailing}</div>}
      </div>
      {hint && !error && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
