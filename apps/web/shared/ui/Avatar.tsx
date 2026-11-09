import { PRESENCE_COLORS, readableTextColor, sanitizeDisplayName } from "@repo/common";
// TODO(ui): move graphemes/initials into packages/common (sync/presence.ts) so shared/ does
// not import from a feature. Checked in U2: presence-view.ts imports only the @repo/common
// barrel (pure TS, no dagre) and a type, so no Konva or editor code comes with it.
import { initials } from "@/features/editor/lib/presence-view";
import { cx } from "./lib/overlay";
import styles from "./Avatar.module.css";

const PALETTE: ReadonlySet<string> = new Set(PRESENCE_COLORS);

interface AvatarProps {
  /** Display name; rendered as text only, through sanitizeDisplayName. */
  name: string;
  /**
   * A presence colour (colorForUser). Only palette colours are drawn (rule 21); anything
   * else falls back to the neutral look.
   */
  color?: string;
  /** Accessible name when it differs from the name (e.g. "You"). */
  label?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

/** Initials in a circle (whole graphemes, so emoji and accents are never split). */
export function Avatar({ name, color, label, size = "md", className }: AvatarProps) {
  const safeName = sanitizeDisplayName(name) || "Unnamed";
  const fill = color && PALETTE.has(color) ? color : null;
  return (
    <span
      role="img"
      aria-label={label ?? safeName}
      title={safeName}
      className={cx(styles.avatar, styles[size], !fill && styles.neutral, className)}
      style={fill ? { background: fill, color: readableTextColor(fill) } : undefined}
    >
      <span aria-hidden="true">{initials(safeName)}</span>
    </span>
  );
}
