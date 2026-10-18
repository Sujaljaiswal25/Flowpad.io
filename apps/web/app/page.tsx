import Link from "next/link";
import styles from "./page.module.css";

// Public landing page. Loads no session: guests go straight to /draw.
export default function Home() {
  return (
    <main className={styles.page}>
      <h1>Excalidraw Clone</h1>
      <p>A whiteboard for sketching diagrams, with real-time collaboration and AI.</p>
      <div className={styles.actions}>
        <Link href="/draw" className={styles.primary}>
          Start drawing
        </Link>
        <Link href="/signin" className={styles.secondary}>
          Sign in
        </Link>
      </div>
    </main>
  );
}
