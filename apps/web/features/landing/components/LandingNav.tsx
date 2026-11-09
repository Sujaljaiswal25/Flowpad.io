"use client";

import Link from "next/link";
import { Menu as MenuIcon } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Logo } from "@/shared/ui/Logo";
import { Menu, type MenuEntry } from "@/shared/ui/Menu";
import { ThemeToggle } from "@/shared/ui/ThemeToggle";
import { APP_NAME } from "@/shared/brand";
import { MAIN_CONTENT_ID } from "../lib/anchors";
import { NAV_COPY } from "../lib/copy";
import styles from "./LandingNav.module.css";

// Phones: the section links (and Sign in) move into one menu.
const PHONE_MENU: MenuEntry[] = [
  ...NAV_COPY.links.map((link) => ({ kind: "link" as const, ...link })),
  { kind: "separator" },
  { kind: "link", href: "/signin", label: NAV_COPY.signIn },
];

/**
 * Sticky top bar of the public pages: the skip link (first focusable element), the logo,
 * section links, theme toggle, Sign in and Start drawing. The only client part of the
 * landing page (Menu and ThemeToggle need state); it never loads the session.
 */
export function LandingNav() {
  return (
    <>
      <a className={styles.skip} href={`#${MAIN_CONTENT_ID}`}>
        {NAV_COPY.skipLink}
      </a>
      <header className={styles.header}>
        <nav className={styles.bar} aria-label="Main">
          <Link href="/" className={styles.home} aria-label={`${APP_NAME} home`}>
            <Logo />
          </Link>
          <ul className={styles.links}>
            {NAV_COPY.links.map((link) => (
              <li key={link.href}>
                <a className={styles.link} href={link.href}>
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
          <div className={styles.actions}>
            <ThemeToggle variant="icon" />
            <div className={styles.signIn}>
              <Button href="/signin" variant="ghost" size="sm">
                {NAV_COPY.signIn}
              </Button>
            </div>
            <Button href="/draw" size="sm">
              {NAV_COPY.startDrawing}
            </Button>
            <div className={styles.phoneMenu}>
              <Menu
                label={NAV_COPY.menuLabel}
                trigger={<MenuIcon size={18} aria-hidden="true" />}
                iconOnly
                items={PHONE_MENU}
                placement="bottom-end"
              />
            </div>
          </div>
        </nav>
      </header>
    </>
  );
}
