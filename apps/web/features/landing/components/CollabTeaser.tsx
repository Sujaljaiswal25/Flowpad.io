import { readableTextColor } from "@repo/common";
import { COLLAB_COPY } from "../lib/copy";
import { TEASER_CURSOR_COLORS } from "../lib/teaser-colors";
import section from "./Section.module.css";
import styles from "./CollabTeaser.module.css";

// One drift path per cursor (classes in the CSS: transform-only keyframes).
const PATHS = [styles.pathA, styles.pathB, styles.pathC];

/** Cursor arrow like the canvas's remote cursors, filled with the presence color. */
function CursorArrow({ color }: { color: string }) {
  return (
    <svg className={styles.arrow} viewBox="0 0 16 16" width="16" height="16" focusable="false">
      <path d="M2 1.5 14 7.2 8.4 8.6 5.6 14.3Z" fill={color} className={styles.arrowOutline} />
    </svg>
  );
}

/**
 * Text plus a small decorative canvas where three named cursors drift (CSS only, transform
 * only, aria-hidden). With prefers-reduced-motion the cursors stay still.
 */
export function CollabTeaser() {
  return (
    <section className={`${section.section} ${styles.teaser}`} aria-labelledby="collab-title">
      <div className={styles.copy}>
        <h2 id="collab-title" className={styles.title}>
          {COLLAB_COPY.title}
        </h2>
        <p className={styles.text}>{COLLAB_COPY.text}</p>
      </div>
      <div className={styles.canvas} aria-hidden="true">
        <div className={`${styles.shape} ${styles.shapeA}`} />
        <div className={styles.connector} />
        <div className={`${styles.shape} ${styles.shapeB}`} />
        {COLLAB_COPY.cursorNames.map((name, index) => {
          const color = TEASER_CURSOR_COLORS[index % TEASER_CURSOR_COLORS.length] ?? "";
          return (
            <div key={name} className={`${styles.cursor} ${PATHS[index] ?? ""}`}>
              <CursorArrow color={color} />
              <span
                className={styles.name}
                style={{ background: color, color: readableTextColor(color) }}
              >
                {name}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
