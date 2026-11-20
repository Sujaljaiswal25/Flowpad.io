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
  dotTitle,
  className,
}: {
  label: string;
  tone: SaveStatusTone;
  /** A failure: the text itself is shown in the warning color too. */
  alert?: boolean;
  /** Native tooltip of the dot, for layouts that hide the text visually (it stays in the DOM). */
  dotTitle?: string;
  className?: string;
}) {
  return (
    <span className={cx(styles.status, className)} data-tone={tone} data-alert={alert || undefined}>
      <span className={styles.dot} aria-hidden="true" title={dotTitle} />
      <span className={styles.label} role="status" aria-live="polite">
        {label}
      </span>
    </span>
  );
}
