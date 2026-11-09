import styles from "./Dashboard.module.css";

/** Decorative art for the empty dashboard: two boxes joined by an arrow (tokens only). */
export function EmptyIllustration() {
  return (
    <svg
      className={styles.illustration}
      viewBox="0 0 160 96"
      width="160"
      height="96"
      aria-hidden="true"
      focusable="false"
    >
      <rect className={styles.artBox} x="8" y="20" width="52" height="36" rx="8" />
      <rect className={styles.artBoxAccent} x="100" y="40" width="52" height="36" rx="8" />
      <path className={styles.artLine} d="M60 38h20a8 8 0 0 1 8 8v12h10" />
      <path className={styles.artLine} d="m94 53 6 5-6 5" />
    </svg>
  );
}
