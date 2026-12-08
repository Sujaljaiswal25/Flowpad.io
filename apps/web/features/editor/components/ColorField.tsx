"use client";

import { Plus } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { Button } from "@/shared/ui/Button";
import { Popover } from "@/shared/ui/Popover";
import { useTheme } from "@/shared/ui/ThemeProvider";
import { isColorChecked, parseCustomColor } from "../lib/custom-color";
import type { ColorField as ColorFieldName } from "../lib/custom-color";
import type { Mixed } from "../lib/style";
import type { StyleOption } from "../lib/style-options";
import { themeColor } from "../lib/theme-color";
import styles from "./StylePanel.module.css";

interface ColorFieldProps {
  field: ColorFieldName;
  /** Name of the radiogroup, e.g. "Stroke color". */
  label: string;
  options: readonly StyleOption<string>[];
  value: string | Mixed | undefined;
  onPick: (color: string) => void;
}

// A mouse click must not leave focus on a swatch: Space (pan) and tool shortcuts keep
// working. Keyboard users still Tab to the group and use the arrow keys.
function keepFocusOff(event: MouseEvent<HTMLButtonElement>) {
  event.preventDefault();
}

/**
 * Palette swatches (a radiogroup with arrow keys) plus "More colors": a popover with a hex
 * input. Swatches are drawn in the current theme (themeColor, rule U2); stored and compared
 * colours stay the originals. A stored colour outside the palette shows as one more
 * checked swatch.
 */
export function ColorField({ field, label, options, value, onPick }: ColorFieldProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const custom =
    typeof value === "string" && !options.some((option) => isColorChecked(value, option.value))
      ? value
      : null;
  const choices: StyleOption<string>[] = custom
    ? [...options, { value: custom, label: `Custom ${custom}` }]
    : [...options];
  const checkedIndex = choices.findIndex((option) => isColorChecked(value, option.value));
  // Roving tabindex: the checked swatch, or the first one when nothing is checked (Mixed).
  const tabStop = checkedIndex === -1 ? 0 : checkedIndex;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const buttons = [
      ...(groupRef.current?.querySelectorAll<HTMLButtonElement>("[role=radio]") ?? []),
    ];
    const current = buttons.findIndex((button) => button === document.activeElement);
    const next = (Math.max(current, 0) + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
    const option = choices[next];
    if (option) onPick(option.value);
  };

  return (
    <div className={styles.colorRow}>
      {/* eslint-disable-next-line jsx-a11y/interactive-supports-focus -- roving tabindex (WAI-ARIA radio group): the checked radio takes focus, not the group */}
      <div
        ref={groupRef}
        className={styles.swatches}
        role="radiogroup"
        aria-label={label}
        onKeyDown={onKeyDown}
      >
        {choices.map((option, index) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={index === checkedIndex}
            aria-label={`${label}: ${option.label}`}
            title={option.label}
            tabIndex={index === tabStop ? 0 : -1}
            className={styles.swatchButton}
            onMouseDown={keepFocusOff}
            onClick={() => onPick(option.value)}
          >
            <Swatch color={option.value} />
          </button>
        ))}
      </div>
      <Popover
        label={`Custom ${label.toLowerCase()}`}
        trigger={<Plus size={14} aria-hidden="true" />}
        triggerLabel={`More colors for ${label.toLowerCase()}`}
        triggerTitle="More colors"
        triggerClassName={styles.moreButton}
        keepCanvasFocus
      >
        {(close) => (
          <HexForm
            field={field}
            stored={typeof value === "string" ? value : ""}
            onApply={(color) => {
              onPick(color);
              close();
            }}
          />
        )}
      </Popover>
    </div>
  );
}

/** Shows the colour as it will be DRAWN in the current theme; transparent is checkered. */
function Swatch({ color }: { color: string }) {
  const { resolved } = useTheme();
  const transparent = color.trim().toLowerCase() === "transparent";
  return (
    <span
      className={transparent ? `${styles.swatch} ${styles.transparent}` : styles.swatch}
      style={transparent ? undefined : { background: themeColor(color, resolved) }}
    />
  );
}

function HexForm({
  field,
  stored,
  onApply,
}: {
  field: ColorFieldName;
  stored: string;
  onApply: (color: string) => void;
}) {
  const inputId = useId();
  const hintId = useId();
  const errorId = useId();
  const [text, setText] = useState(stored === "transparent" ? "" : stored);
  const [error, setError] = useState(false);
  const preview = parseCustomColor(text, field) ?? (stored || null);

  return (
    <form
      className={styles.hexForm}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        const color = parseCustomColor(text, field);
        if (color === null) {
          setError(true);
          return;
        }
        onApply(color);
      }}
    >
      <label htmlFor={inputId} className={styles.fieldLabel}>
        Hex color
      </label>
      <div className={styles.hexRow}>
        {preview ? <Swatch color={preview} /> : <span className={styles.swatch} />}
        <input
          id={inputId}
          className={styles.hexInput}
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={16}
          value={text}
          aria-invalid={error || undefined}
          aria-describedby={error ? `${errorId} ${hintId}` : hintId}
          onChange={(event) => {
            setText(event.target.value);
            setError(false);
          }}
        />
        <Button type="submit" size="sm" className={styles.applyButton}>
          Apply
        </Button>
      </div>
      <p id={hintId} className={styles.hint}>
        # and 3 or 6 hex digits
      </p>
      {error && (
        <p id={errorId} className={styles.error}>
          Not a hex color. Use # followed by 3 or 6 digits from 0-9 and a-f.
        </p>
      )}
    </form>
  );
}
