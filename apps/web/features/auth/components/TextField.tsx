"use client";

import styles from "@/shared/ui/AuthForm.module.css";

type Props = {
  name: string;
  label: string;
  type: "text" | "email" | "password";
  autoComplete: "name" | "email" | "current-password" | "new-password";
  value: string;
  error: string | undefined;
  hint?: string;
  onChange: (value: string) => void;
  inputRef: (element: HTMLInputElement | null) => void;
};

/** A labelled input with its error (and hint) wired up through aria-describedby. */
export function TextField({
  name,
  label,
  type,
  autoComplete,
  value,
  error,
  hint,
  onChange,
  inputRef,
}: Props) {
  const id = `field-${name}`;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ");
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <input
        ref={inputRef}
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        spellCheck={false}
      />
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
