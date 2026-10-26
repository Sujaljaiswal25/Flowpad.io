// "Edited 5 minutes ago" on the dashboard cards. Pure: the caller passes the clock.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Largest unit first: [unit, size in ms, used while the age is below `below`]. */
const UNITS: [Intl.RelativeTimeFormatUnit, number, number][] = [
  ["minute", MINUTE, HOUR],
  ["hour", HOUR, DAY],
  ["day", DAY, 7 * DAY],
  ["week", 7 * DAY, 30 * DAY],
  ["month", 30 * DAY, 365 * DAY],
  ["year", 365 * DAY, Infinity],
];

const JUST_NOW_BELOW = 45 * SECOND;

const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** A future timestamp (clock skew between server and browser) counts as "just now". */
export function formatEdited(updatedAt: string, now: number): string {
  const time = Date.parse(updatedAt);
  if (Number.isNaN(time)) return "Edited";
  const age = now - time;
  if (age < JUST_NOW_BELOW) return "Edited just now";
  for (const [unit, size, below] of UNITS) {
    if (age < below) return `Edited ${format.format(-Math.max(1, Math.floor(age / size)), unit)}`;
  }
  return "Edited";
}
