import Link from "next/link";
import { APP_NAME } from "@/shared/brand";
import { Logo } from "@/shared/ui/Logo";
import { FOOTER_COPY } from "../lib/copy";
import styles from "./LandingFooter.module.css";

/** Footer of the public pages: product name and the main links. */
export function LandingFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <Link href="/" className={styles.home} aria-label={`${APP_NAME} home`}>
          <Logo />
        </Link>
        <nav aria-label={FOOTER_COPY.navLabel}>
          <ul className={styles.links}>
            {FOOTER_COPY.links.map((link) => (
              <li key={link.href}>
                <Link className={styles.link} href={link.href}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
