import type { Metadata } from "next";
import {
  CollabTeaser,
  CtaBand,
  FeatureGrid,
  Hero,
  HowItWorks,
  LandingFooter,
  LandingNav,
  MAIN_CONTENT_ID,
} from "@/features/landing";
import { APP_NAME, APP_TAGLINE } from "@/shared/brand";
import styles from "./page.module.css";

const TITLE = `${APP_NAME}: draw diagrams together`;

// TODO(hosting): add metadataBase and an og:image once the public site URL is known.
export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: APP_TAGLINE,
  openGraph: { type: "website", siteName: APP_NAME, title: TITLE, description: APP_TAGLINE },
  twitter: { card: "summary", title: TITLE, description: APP_TAGLINE },
};

// Public landing page (U3.1). Static: no session, no editor, no Konva. LandingNav is the
// only client component; guests go straight to /draw.
export default function Home() {
  return (
    <>
      <LandingNav />
      <main id={MAIN_CONTENT_ID} className={styles.main} tabIndex={-1}>
        <Hero />
        <FeatureGrid />
        <HowItWorks />
        <CollabTeaser />
        <CtaBand />
      </main>
      <LandingFooter />
    </>
  );
}
