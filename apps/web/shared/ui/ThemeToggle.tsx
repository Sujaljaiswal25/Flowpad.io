"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useId, useSyncExternalStore } from "react";
import type { MouseEvent } from "react";
import { nextTheme, THEME_LABELS, THEMES, type Theme } from "./lib/theme-cookie";
import { useTheme } from "./ThemeProvider";
import styles from "./ThemeToggle.module.css";

const ICONS = { light: Sun, system: Monitor, dark: Moon } satisfies Record<Theme, unknown>;
const ICON_SIZE = 16;

const noSubscribe = () => () => {};
/** false on the server and during hydration, true after: the cookie is only known then. */
function useHydrated() {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

/** Overlay controls over the canvas keep focus where it was (Space must not press them). */
function noFocus(event: MouseEvent) {
  event.preventDefault();
}

interface ThemeToggleProps {
  /** "segmented": Light, System, Dark radios. "icon": one button that cycles them. */
  variant: "segmented" | "icon";
  /** Floating over the canvas: adds data-ui-overlay and keeps focus off on mouse press. */
  overlay?: boolean;
  className?: string;
}

/**
 * Theme preference control. Until hydrated it renders a same-size, hidden placeholder,
 * so the wrong option is never shown selected.
 */
export function ThemeToggle({ variant, overlay = false, className }: ThemeToggleProps) {
  const { preference, setPreference } = useTheme();
  const hydrated = useHydrated();
  const name = useId();
  const overlayProps = overlay ? { "data-ui-overlay": "" } : {};
  const onMouseDown = overlay ? noFocus : undefined;
  const placeholder = hydrated ? "" : ` ${styles.placeholder}`;

  // A label click focuses its radio even when mousedown is prevented; over the canvas a
  // mouse click must not keep focus, so cancel the label activation and pick directly.
  // Keyboard (detail 0) keeps the native radio behaviour.
  const pickWithoutFocus = (event: MouseEvent, theme: Theme) => {
    if (event.detail === 0 || !hydrated) return;
    event.preventDefault();
    setPreference(theme);
  };

  if (variant === "icon") {
    const Icon = ICONS[preference];
    const next = nextTheme(preference);
    const label = `Theme: ${THEME_LABELS[preference]}. Switch to ${THEME_LABELS[next]}`;
    return (
      <button
        type="button"
        className={`${styles.iconButton}${placeholder} ${className ?? ""}`}
        aria-label={label}
        title={label}
        disabled={!hydrated}
        aria-hidden={hydrated ? undefined : true}
        onMouseDown={onMouseDown}
        onClick={() => setPreference(next)}
        {...overlayProps}
      >
        {hydrated && <Icon size={ICON_SIZE} aria-hidden="true" />}
      </button>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      aria-hidden={hydrated ? undefined : true}
      className={`${styles.segmented}${placeholder} ${className ?? ""}`}
      {...overlayProps}
    >
      {THEMES.map((theme) => {
        const Icon = ICONS[theme];
        return (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- the label wraps a native radio that handles the keyboard; the label click only skips focusing it over the canvas
          <label
            key={theme}
            className={styles.option}
            onMouseDown={onMouseDown}
            onClick={overlay ? (event) => pickWithoutFocus(event, theme) : undefined}
          >
            <input
              type="radio"
              className={styles.radio}
              name={name}
              value={theme}
              checked={hydrated && preference === theme}
              disabled={!hydrated}
              onChange={() => setPreference(theme)}
            />
            <Icon size={ICON_SIZE} aria-hidden="true" />
            <span>{THEME_LABELS[theme]}</span>
          </label>
        );
      })}
    </div>
  );
}
