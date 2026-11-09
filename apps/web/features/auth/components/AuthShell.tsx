import Link from "next/link";
import type { ReactNode } from "react";
import { HeroVisual } from "@/features/landing/components/HeroVisual";
import { APP_NAME, APP_TAGLINE } from "@/shared/brand";
import { Logo } from "@/shared/ui/Logo";
import { ThemeToggle } from "@/shared/ui/ThemeToggle";
import styles from "./AuthShell.module.css";

/**
 * Frame of /signin and /signup (U4): the logo links home (top left), the theme toggle sits
 * top right. Phones get a centered card; from 1024 px a decorative brand panel (logo, the
 * tagline and the homepage diagram) sits beside the form. The panel is aria-hidden with no
 * headings, so the form's h1 is the page's only heading; hidden on phones, its lazy image
 * is never requested there.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <header className={styles.top}>
        <Link href="/" className={styles.home} aria-label={`${APP_NAME} home`}>
          <Logo />
        </Link>
        <ThemeToggle variant="icon" />
      </header>
      <main className={styles.main}>
        <div className={styles.formColumn}>{children}</div>
        <div className={styles.panel} aria-hidden="true">
          <Logo className={styles.panelLogo} />
          <p className={styles.tagline}>{APP_TAGLINE}</p>
          <HeroVisual decorative />
        </div>
      </main>
    </div>
  );
}
