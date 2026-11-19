import type { SaveStatusTone } from "./lib/save-status";
import { cx } from "./lib/overlay";
import styles from "./SaveStatus.module.css";

/**
 * A save status: a colored dot (decoration, aria-hidden) and the text, which is the one
 * polite status region of its header and carries the meaning on its own.
 */
export function SaveStatus({
  label,
  tone,
  alert = false,
  className,
}: {
  label: string;
  tone: SaveStatusTone;
  /** A failure: the text itself is shown in the warning color too. */
  alert?: boolean;
  className?: string;
}) {
  return (
    <span className={cx(styles.status, className)} data-tone={tone} data-alert={alert || undefined}>
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.label} role="status" aria-live="polite">
        {label}
      </span>
    </span>
  );
}
