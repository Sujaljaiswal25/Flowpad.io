import Link from "next/link";
import styles from "../auth/AuthForm.module.css";

/** Placeholder for /canvas/<id> until task 3.6 (WsAdapter and the editor page). */
export function CanvasPagePlaceholder({ id }: { id: string }) {
  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <h1>Canvas</h1>
        <p>The collaborative editor for this canvas arrives in task 3.6.</p>
        <p className={styles.hint}>Canvas id: {id}</p>
        <p className={styles.switch}>
          <Link href="/dashboard">Back to your canvases</Link>
        </p>
      </div>
    </main>
  );
}
