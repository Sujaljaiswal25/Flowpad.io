"use client";

import type { ReactNode } from "react";
import { TextField as BaseTextField } from "@/shared/ui/TextField";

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
  /** A control inside the input (the password Show/Hide button). */
  trailing?: ReactNode;
};

/**
 * The auth forms' field: the shared TextField with the auth props (ids stay `field-<name>`,
 * `field-<name>-error` and `field-<name>-hint`, so use-auth-form focus and tests keep working).
 */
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
  trailing,
}: Props) {
  return (
    <BaseTextField
      id={`field-${name}`}
      name={name}
      label={label}
      type={type}
      autoComplete={autoComplete}
      value={value}
      error={error}
      hint={hint}
      onChange={onChange}
      inputRef={inputRef}
      trailing={trailing}
      spellCheck={false}
    />
  );
}
