import { Download, Keyboard, Link2, MousePointer2, Shapes, Sparkles } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { FEATURES_COPY, type FeatureIcon } from "../lib/copy";
import section from "./Section.module.css";
import styles from "./FeatureGrid.module.css";

const ICONS: Record<FeatureIcon, LucideIcon> = {
  tools: Shapes,
  ai: Sparkles,
  collab: MousePointer2,
  share: Link2,
  export: Download,
  keyboard: Keyboard,
};

/** Six feature cards (anchor target of the "Features" nav link). */
export function FeatureGrid() {
  return (
    <section id="features" className={section.section} aria-labelledby="features-title">
      <h2 id="features-title" className={section.title}>
        {FEATURES_COPY.title}
      </h2>
      <p className={section.intro}>{FEATURES_COPY.intro}</p>
      <ul className={styles.grid}>
        {FEATURES_COPY.items.map((item) => {
          const Icon = ICONS[item.icon];
          return (
            <li key={item.title} className={styles.card}>
              <span className={styles.icon} aria-hidden="true">
                <Icon size={20} />
              </span>
              <h3 className={styles.title}>{item.title}</h3>
              <p className={styles.text}>{item.text}</p>
              {"chip" in item && item.chip && (
                <p className={styles.chip}>
                  <span className={styles.chipLabel}>{FEATURES_COPY.chipLabel} </span>
                  <q className={styles.prompt}>{item.chip}</q>
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
