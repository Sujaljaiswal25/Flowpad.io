import { Button } from "@/shared/ui/Button";
import styles from "@/shared/ui/AuthForm.module.css";

/** A full-page message instead of the editor (not found, no access, deleted). Never retries. */
export function CanvasProblem({ title, text }: { title: string; text: string }) {
  return (
    <main className={styles.page}>
      <div className={styles.card} role="alert">
        <h1>{title}</h1>
        <p>{text}</p>
        <Button href="/dashboard" variant="primary">
          Back to dashboard
        </Button>
      </div>
    </main>
  );
}
