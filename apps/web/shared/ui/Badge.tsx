import type { ReactNode } from "react";
import { cx } from "./lib/overlay";
import styles from "./Badge.module.css";

export type BadgeVariant = "neutral" | "accent" | "success" | "warning" | "danger";

/** A small label ("Editor", "View only"). Text only; colour never carries the meaning alone. */
export function Badge({
  variant = "neutral",
  children,
  className,
}: {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}) {
  return <span className={cx(styles.badge, styles[variant], className)}>{children}</span>;
}
