import Link from "next/link";
import styles from "@/shared/ui/AuthForm.module.css";

/** A full-page message instead of the editor (not found, no access, deleted). Never retries. */
export function CanvasProblem({ title, text }: { title: string; text: string }) {
  return (
    <main className={styles.page}>
      <div className={styles.card} role="alert">
        <h1>{title}</h1>
        <p>{text}</p>
        <p className={styles.switch}>
          <Link href="/dashboard">Back to dashboard</Link>
        </p>
      </div>
    </main>
  );
}
