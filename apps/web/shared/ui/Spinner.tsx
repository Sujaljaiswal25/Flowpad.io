import { cx } from "./lib/overlay";
import styles from "./Spinner.module.css";

interface SpinnerProps {
  size?: "sm" | "md" | "lg";
  /** Announced name ("Loading"). Decorative spinners (inside a busy button) pass null. */
  label?: string | null;
  className?: string;
}

/**
 * A rotating arc in the current text colour. With reduced motion it stays a static arc,
 * so the loading state is still visible.
 */
export function Spinner({ size = "md", label = "Loading", className }: SpinnerProps) {
  const a11y =
    label === null ? { "aria-hidden": true as const } : { role: "status", "aria-label": label };
  return (
    <span className={cx(styles.spinner, styles[size], className)} {...a11y}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle className={styles.track} cx="12" cy="12" r="9" strokeWidth="3" />
        <circle className={styles.arc} cx="12" cy="12" r="9" strokeWidth="3" />
      </svg>
    </span>
  );
}
