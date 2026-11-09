import { PRIVACY_COPY, PRIVACY_LAST_UPDATED } from "../lib/privacy-copy";
import styles from "./PrivacyContent.module.css";

// Fixed locale and time zone: the page is prerendered, so the date never depends on the
// build machine.
const LAST_UPDATED_TEXT = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
}).format(new Date(`${PRIVACY_LAST_UPDATED}T00:00:00Z`));

/** The /privacy page body: one h1, an h2 per section, plain lists. */
export function PrivacyContent() {
  return (
    <article className={styles.article}>
      <h1 className={styles.title}>{PRIVACY_COPY.title}</h1>
      <p className={styles.updated}>
        {PRIVACY_COPY.lastUpdatedLabel}:{" "}
        <time dateTime={PRIVACY_LAST_UPDATED}>{LAST_UPDATED_TEXT}</time>
      </p>
      <p className={styles.intro}>{PRIVACY_COPY.intro}</p>
      {PRIVACY_COPY.sections.map((section) => (
        <section
          key={section.id}
          id={section.id}
          className={styles.section}
          aria-labelledby={`${section.id}-title`}
        >
          <h2 id={`${section.id}-title`} className={styles.heading}>
            {section.title}
          </h2>
          <ul className={styles.points}>
            {section.points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}
