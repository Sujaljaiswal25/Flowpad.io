"use client";

import { ChevronDown } from "lucide-react";
import { cx } from "./lib/overlay";
import fieldStyles from "./TextField.module.css";
import styles from "./Select.module.css";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SelectProps<T extends string> {
  id: string;
  label: string;
  // T comes from value only; options and onChange are checked against it.
  options: readonly SelectOption<NoInfer<T>>[];
  value: T;
  onChange(value: NoInfer<T>): void;
  hint?: string;
  error?: string;
  disabled?: boolean;
  /** The label stays for screen readers but is not shown. */
  hideLabel?: boolean;
  className?: string;
  "data-preview"?: "hover" | "focus";
}

/** A styled native <select> (no custom listbox): keyboard, touch and forms come for free. */
export function Select<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  hint,
  error,
  disabled,
  hideLabel = false,
  className,
  ...rest
}: SelectProps<T>) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  return (
    <div className={cx(fieldStyles.field, className)}>
      <label htmlFor={id} className={hideLabel ? fieldStyles.visuallyHidden : fieldStyles.label}>
        {label}
      </label>
      <div className={styles.wrap}>
        <select
          id={id}
          className={cx(fieldStyles.control, styles.select)}
          value={value}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          data-preview={rest["data-preview"]}
          onChange={(event) => onChange(event.target.value as T)}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown className={styles.chevron} size={16} aria-hidden="true" />
      </div>
      {hint && !error && (
        <p id={hintId} className={fieldStyles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={fieldStyles.error}>
          {error}
        </p>
      )}
    </div>
  );
}
