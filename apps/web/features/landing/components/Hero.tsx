import { Button } from "@/shared/ui/Button";
import { HERO_COPY } from "../lib/copy";
import { HeroVisual } from "./HeroVisual";
import styles from "./Hero.module.css";

/** The page's only h1, the two calls to action and the hero diagram. */
export function Hero() {
  return (
    <section className={styles.hero} aria-labelledby="hero-title">
      <div className={styles.text}>
        <h1 id="hero-title" className={styles.title}>
          {HERO_COPY.title}
        </h1>
        <p className={styles.subtitle}>{HERO_COPY.subtitle}</p>
        <div className={styles.actions}>
          <Button href="/draw" size="lg">
            {HERO_COPY.primary}
          </Button>
          <Button href="/signup" variant="secondary" size="lg">
            {HERO_COPY.secondary}
          </Button>
        </div>
        <p className={styles.note}>{HERO_COPY.note}</p>
      </div>
      <HeroVisual />
    </section>
  );
}
