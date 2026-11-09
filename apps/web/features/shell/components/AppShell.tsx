import Link from "next/link";
import type { ReactNode } from "react";
import { APP_NAME } from "@/shared/brand";
import { Logo } from "@/shared/ui/Logo";
import { UserMenu } from "./UserMenu";
import styles from "./AppShell.module.css";

/**
 * Top bar of the signed-in pages outside the editor (dashboard, later settings): the logo
 * links to the dashboard, the user menu sits on the right. Rendered by
 * app/(app)/(shell)/layout.tsx, inside SessionGate, so the user is known.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <header className={styles.bar}>
        <Link href="/dashboard" className={styles.home} aria-label={`${APP_NAME} dashboard`}>
          <Logo />
        </Link>
        <UserMenu />
      </header>
      {children}
    </div>
  );
}
