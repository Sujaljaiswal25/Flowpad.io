import { useId } from "react";
import type { ReactNode } from "react";
import styles from "./StylePanel.module.css";

/**
 * One titled section of the style panel. `mixed` shows "Mixed" next to the title; `aside`
 * replaces it with other content (e.g. the opacity value).
 */
export function PanelSection({
  title,
  mixed = false,
  aside,
  children,
}: {
  title: string;
  mixed?: boolean;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className={styles.section}>
      <div className={styles.sectionHead}>
        <h3 id={id} className={styles.title}>
          {title}
        </h3>
        {aside ?? (mixed && <span className={styles.mixed}>Mixed</span>)}
      </div>
      {children}
    </div>
  );
}

/** A labelled row inside a section (e.g. Font, Size and Align in Text). */
export function PanelField({
  label,
  mixed = false,
  children,
}: {
  label: string;
  mixed?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={styles.field}>
      <div className={styles.fieldHead}>
        <span className={styles.fieldLabel}>{label}</span>
        {mixed && <span className={styles.mixed}>Mixed</span>}
      </div>
      {children}
    </div>
  );
}
