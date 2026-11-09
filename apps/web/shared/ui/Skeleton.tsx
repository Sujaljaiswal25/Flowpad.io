import type { CSSProperties } from "react";
import { cx } from "./lib/overlay";
import styles from "./Skeleton.module.css";

/** A grey placeholder block while content loads. Hidden from assistive tech. */
export function Skeleton({
  width,
  height,
  round = false,
  className,
}: {
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  /** A circle (avatars). */
  round?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cx(styles.skeleton, round && styles.round, className)}
      style={{ width, height }}
      aria-hidden="true"
    />
  );
}
