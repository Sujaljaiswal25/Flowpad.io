import type { ReactNode } from "react";
import { cx } from "./lib/overlay";
import styles from "./Kbd.module.css";

/** One key of a shortcut hint ("Ctrl", "Z"). */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cx(styles.kbd, className)}>{children}</kbd>;
}

/** A key combination: each key in its own Kbd ("Ctrl" "Shift" "Z"). */
export function KbdCombo({ keys, className }: { keys: readonly string[]; className?: string }) {
  return (
    <span className={cx(styles.combo, className)}>
      {keys.map((key, index) => (
        <Kbd key={`${key}-${index}`}>{key}</Kbd>
      ))}
    </span>
  );
}
