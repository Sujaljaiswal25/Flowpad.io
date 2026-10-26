import Link from "next/link";
import styles from "./AiSignInHint.module.css";

/** /draw only: guests never get the AI panel and never call the AI endpoints (PRD AI-1). */
export function AiSignInHint() {
  return (
    <p className={styles.hint} data-ui-overlay="">
      <Link href="/signin" className={styles.link}>
        Sign in to use AI
      </Link>
    </p>
  );
}
