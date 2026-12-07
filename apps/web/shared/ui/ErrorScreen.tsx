import type { ReactNode } from "react";
import { Logo } from "./Logo";
import styles from "./ErrorScreen.module.css";

interface ErrorScreenProps {
  title: string;
  children: ReactNode;
  /** Next's error digest: the only detail shown, so a report can be matched to server logs. */
  digest?: string;
  /** The ways back (buttons or links). */
  actions: ReactNode;
}

/**
 * The full-page message of not-found, error and global-error (U8): the brand, a heading, one
 * plain sentence and a way back. Never the error's message or stack.
 */
export function ErrorScreen({ title, children, digest, actions }: ErrorScreenProps) {
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <Logo />
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.text}>{children}</p>
        {digest && <p className={styles.reference}>Reference: {digest}</p>}
        <div className={styles.actions}>{actions}</div>
      </div>
    </main>
  );
}
