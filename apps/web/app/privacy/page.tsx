import type { Metadata } from "next";
import { LandingFooter, LandingNav, MAIN_CONTENT_ID, PrivacyContent } from "@/features/landing";
import { APP_NAME } from "@/shared/brand";
import styles from "../page.module.css";

const DESCRIPTION = `What ${APP_NAME} stores, who can see it and where your data goes.`;

export const metadata: Metadata = {
  title: "Privacy",
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: APP_NAME,
    title: `Privacy | ${APP_NAME}`,
    description: DESCRIPTION,
  },
  twitter: { card: "summary", title: `Privacy | ${APP_NAME}`, description: DESCRIPTION },
};

// Public privacy page (U3.2). Static, outside the proxy matcher: no session, no editor.
export default function PrivacyPage() {
  return (
    <>
      <LandingNav />
      <main id={MAIN_CONTENT_ID} className={styles.main} tabIndex={-1}>
        <PrivacyContent />
      </main>
      <LandingFooter />
    </>
  );
}
