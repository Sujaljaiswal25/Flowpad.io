"use client";

import { useState } from "react";
import { NETWORK_ERROR_MESSAGE } from "../../lib/api";
import styles from "../auth/AuthForm.module.css";
import { useSession } from "../auth/SessionProvider";

/** Placeholder until task 3.4 (canvas list). Rendered only inside SessionGate. */
export function DashboardPlaceholder() {
  const { user, signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSignOut = async () => {
    setSigningOut(true);
    setError(null);
    if (!(await signOut())) {
      setSigningOut(false);
      setError(NETWORK_ERROR_MESSAGE);
    }
  };

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <h1>Dashboard</h1>
        <p>Signed in as {user?.name}.</p>
        {error && (
          <p className={styles.summary} role="alert">
            {error}
          </p>
        )}
        <button type="button" className={styles.primary} onClick={onSignOut} disabled={signingOut}>
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </main>
  );
}
