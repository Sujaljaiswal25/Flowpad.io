import { STEPS_COPY } from "../lib/copy";
import section from "./Section.module.css";
import styles from "./HowItWorks.module.css";

/** Three numbered steps (anchor target of the "How it works" nav link). */
export function HowItWorks() {
  return (
    <section id="how-it-works" className={section.section} aria-labelledby="how-title">
      <h2 id="how-title" className={section.title}>
        {STEPS_COPY.title}
      </h2>
      <ol className={styles.steps}>
        {STEPS_COPY.steps.map((step, index) => (
          <li key={step.title} className={styles.step}>
            <span className={styles.number} aria-hidden="true">
              {index + 1}
            </span>
            <h3 className={styles.title}>{step.title}</h3>
            <p className={styles.text}>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
