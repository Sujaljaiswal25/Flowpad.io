import { Button } from "@/shared/ui/Button";
import { CTA_COPY } from "../lib/copy";
import styles from "./CtaBand.module.css";

/** Final call to action before the footer. */
export function CtaBand() {
  return (
    <section className={styles.band} aria-labelledby="cta-title">
      <h2 id="cta-title" className={styles.title}>
        {CTA_COPY.title}
      </h2>
      <p className={styles.text}>{CTA_COPY.text}</p>
      <div className={styles.actions}>
        <Button href="/draw" size="lg">
          {CTA_COPY.primary}
        </Button>
        <Button href="/signup" variant="secondary" size="lg">
          {CTA_COPY.secondary}
        </Button>
      </div>
    </section>
  );
}
