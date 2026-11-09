import { APP_NAME } from "@/shared/brand";
import { cx } from "./lib/overlay";
import styles from "./Logo.module.css";

interface LogoProps {
  /** "full": mark plus the product name. "mark": the icon alone (decorative). */
  variant?: "full" | "mark";
  className?: string;
}

/**
 * The product mark (two connected boxes, drawn with currentColor and the accent token)
 * and the APP_NAME wordmark. Wrap it in a link where it should navigate.
 */
export function Logo({ variant = "full", className }: LogoProps) {
  return (
    <span className={cx(styles.logo, className)}>
      <svg
        className={styles.mark}
        viewBox="0 0 24 24"
        width="24"
        height="24"
        aria-hidden="true"
        focusable="false"
      >
        <rect className={styles.tile} x="1" y="1" width="22" height="22" rx="6" />
        <rect className={styles.box} x="5" y="5.5" width="6" height="5" rx="1.5" />
        <rect className={styles.box} x="13" y="13.5" width="6" height="5" rx="1.5" />
        <path className={styles.link} d="M8 10.5v5.5h5" />
      </svg>
      {variant === "full" && <span className={styles.name}>{APP_NAME}</span>}
    </span>
  );
}
