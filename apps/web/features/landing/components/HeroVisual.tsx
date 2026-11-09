import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import Image from "next/image";
import { HERO_COPY } from "../lib/copy";
import { svgSize, type SvgSize } from "../lib/svg-size";
import styles from "./HeroVisual.module.css";

const HERO_SRC = "/landing/hero.svg";

/**
 * Reads public/landing/hero.svg when the page is rendered. The landing page is static, so
 * this runs at build time (and per request in dev): dropping the file in is enough.
 */
function heroSize(): SvgSize | null {
  const file = join(process.cwd(), "public", "landing", "hero.svg");
  if (!existsSync(file)) return null;
  return svgSize(readFileSync(file, "utf8"));
}

/**
 * The hero diagram (an SVG exported from the app, so always light) in a canvas-coloured
 * card. Dark theme applies the canvas dark-mode filter to the image only. Without the file
 * (or a readable size) a placeholder card of the same shape keeps the layout stable.
 */
export function HeroVisual() {
  const size = heroSize();
  if (!size) {
    return <div className={`${styles.card} ${styles.placeholder}`} aria-hidden="true" />;
  }
  return (
    <div className={styles.card}>
      <Image
        className={styles.image}
        src={HERO_SRC}
        width={size.width}
        height={size.height}
        alt={HERO_COPY.imageAlt}
        priority
        unoptimized
      />
    </div>
  );
}
