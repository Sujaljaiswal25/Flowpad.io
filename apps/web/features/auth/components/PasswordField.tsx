"use client";

import { Eye, EyeOff } from "lucide-react";
import { useCallback, useLayoutEffect, useRef } from "react";
import { IconButton } from "@/shared/ui/IconButton";
import { TextField } from "./TextField";

type Props = {
  autoComplete: "current-password" | "new-password";
  value: string;
  error: string | undefined;
  hint?: string;
  onChange: (value: string) => void;
  inputRef: (element: HTMLInputElement | null) => void;
  /** Controlled by the form, so it can hide the password again on submit. */
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
};

type Selection = { start: number | null; end: number | null };

/**
 * The auth password field with a Show/Hide toggle (U4). Only the input type changes: name,
 * id and autocomplete stay, so password managers keep working. The toggle is a plain
 * button (type="button", in the tab order), so Enter in the field still submits the form.
 * The caret and selection are restored after the type switch.
 */
export function PasswordField({
  autoComplete,
  value,
  error,
  hint,
  onChange,
  inputRef,
  visible,
  onVisibleChange,
}: Props) {
  const input = useRef<HTMLInputElement | null>(null);
  const selection = useRef<Selection | null>(null);

  const setInput = useCallback(
    (element: HTMLInputElement | null) => {
      input.current = element;
      inputRef(element);
    },
    [inputRef],
  );

  // A type change can reset the selection in some browsers: put it back.
  useLayoutEffect(() => {
    const saved = selection.current;
    selection.current = null;
    if (saved && input.current && saved.start !== null && saved.end !== null) {
      input.current.setSelectionRange(saved.start, saved.end);
    }
  }, [visible]);

  const toggle = () => {
    const element = input.current;
    selection.current = element
      ? { start: element.selectionStart, end: element.selectionEnd }
      : null;
    onVisibleChange(!visible);
  };

  return (
    <TextField
      name="password"
      label="Password"
      type={visible ? "text" : "password"}
      autoComplete={autoComplete}
      value={value}
      error={error}
      hint={hint}
      onChange={onChange}
      inputRef={setInput}
      trailing={
        <IconButton
          aria-label="Show password"
          pressed={visible}
          size="sm"
          icon={visible ? <EyeOff size={16} /> : <Eye size={16} />}
          onClick={toggle}
        />
      }
    />
  );
}
