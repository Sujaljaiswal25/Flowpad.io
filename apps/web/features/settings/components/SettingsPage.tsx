"use client";

import { colorForUser, sanitizeDisplayName } from "@repo/common";
import { LogOut } from "lucide-react";
import { useId } from "react";
import { useSession } from "@/features/auth";
import { useSignOut } from "@/features/shell/hooks/use-sign-out";
import { Avatar } from "@/shared/ui/Avatar";
import { Button } from "@/shared/ui/Button";
import { StatusMessage } from "@/shared/ui/StatusMessage";
import { ThemeToggle } from "@/shared/ui/ThemeToggle";
import styles from "./SettingsPage.module.css";

/**
 * /settings (U5.3), inside the app shell and SessionGate, so the user is known. Profile is
 * read-only (name sanitized, email as plain text, both never logged), Appearance is the
 * theme cookie through ThemeToggle, Session signs out with the user menu's rules.
 */
export function SettingsPage() {
  const { user } = useSession();
  const { run, signingOut, status, clearStatus } = useSignOut();
  const profileId = useId();
  const appearanceId = useId();
  const sessionId = useId();

  const name = sanitizeDisplayName(user?.name ?? "") || "Account";

  return (
    <main className={styles.main}>
      <h1 className={styles.heading}>Settings</h1>

      <section className={styles.card} aria-labelledby={profileId}>
        <h2 id={profileId} className={styles.cardTitle}>
          Profile
        </h2>
        <div className={styles.profile}>
          <span aria-hidden="true" className={styles.avatar}>
            <Avatar name={name} color={user ? colorForUser(user.id) : undefined} size="lg" />
          </span>
          <dl className={styles.fields}>
            <div className={styles.field}>
              <dt className={styles.label}>Name</dt>
              <dd className={styles.value}>{name}</dd>
            </div>
            <div className={styles.field}>
              <dt className={styles.label}>Signed in as</dt>
              <dd className={styles.value}>{user?.email ?? ""}</dd>
            </div>
          </dl>
        </div>
      </section>

      <section className={styles.card} aria-labelledby={appearanceId}>
        <h2 id={appearanceId} className={styles.cardTitle}>
          Appearance
        </h2>
        <p className={styles.description}>
          Choose a theme, or let System follow your device. Exports always stay light.
        </p>
        <ThemeToggle variant="segmented" />
      </section>

      <section className={styles.card} aria-labelledby={sessionId}>
        <h2 id={sessionId} className={styles.cardTitle}>
          Session
        </h2>
        <p className={styles.description}>Sign out of this browser.</p>
        <div>
          <Button
            variant="secondary"
            icon={<LogOut size={16} />}
            loading={signingOut}
            onClick={() => void run()}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </Button>
        </div>
      </section>

      {/* Phase 6.1: the "Danger zone" card (delete account, with password confirmation)
          goes here, as the last card. No deletion UI before then. */}

      <StatusMessage status={status} onDismiss={clearStatus} />
    </main>
  );
}
