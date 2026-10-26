"use client";

import { NETWORK_ERROR_MESSAGE } from "@/shared/api/api";
import styles from "@/shared/ui/AuthForm.module.css";
import { useSession } from "./SessionProvider";

/** Renders signed-in content only once the session is confirmed, never stale content. */
export function SessionGate({ children }: { children: React.ReactNode }) {
  const { status, retry } = useSession();
  if (status === "authenticated") return children;
  return (
    <main className={styles.page}>
      {status === "error" ? (
        <div className={styles.card} role="alert">
          <p>{NETWORK_ERROR_MESSAGE}</p>
          <button type="button" className={styles.primary} onClick={retry}>
            Try again
          </button>
        </div>
      ) : (
        <p role="status">{status === "loading" ? "Loading…" : "Redirecting to sign in…"}</p>
      )}
    </main>
  );
}
