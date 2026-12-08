"use client";

import { readableTextColor } from "@repo/common";
import { useMemo, type MouseEvent } from "react";
import { presenceView, type PresenceEntry, useEditorStore } from "@/features/editor";
import { useSession } from "@/features/auth";
import styles from "./PresenceList.module.css";

/** Names listed in the "+N" tooltip; the rest are counted. */
const MAX_OVERFLOW_NAMES = 10;

// A click must not take focus from the canvas (clipboard events, Space to pan).
const keepFocus = (event: MouseEvent) => event.preventDefault();

/**
 * Who is online (PRD COL-5): round avatars, the current user first, at most five then
 * "+N" (`maxAvatars` lowers the five: the phone header shows only you, then "+N"). Not a
 * live region: joins and leaves only change the group's label, which is read when the group
 * is focused. Names are rendered as text only.
 */
export function PresenceList({ maxAvatars }: { maxAvatars?: number }) {
  const { user } = useSession();
  const collaborators = useEditorStore((state) => state.collaborators);
  const view = useMemo(
    () => (user ? presenceView(collaborators, { id: user.id, name: user.name }, maxAvatars) : null),
    [collaborators, user, maxAvatars],
  );
  if (!view) return null;

  const overflowNames = view.hidden.slice(0, MAX_OVERFLOW_NAMES).map((entry) => entry.label);
  const notListed = view.hidden.length - overflowNames.length;
  const overflowText = overflowNames.join(", ") + (notListed > 0 ? ` and ${notListed} more` : "");

  return (
    <div className={styles.presence} role="group" aria-label={view.label}>
      {view.shown.map((entry) => (
        <Avatar key={entry.userId} entry={entry} />
      ))}
      {view.hidden.length > 0 && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- mousedown only keeps canvas focus
        <span
          className={`${styles.avatar} ${styles.more}`}
          role="img"
          aria-label={`${view.hidden.length} more: ${overflowText}`}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable so keyboard users can reveal the names tooltip; aria-label already gives them
          tabIndex={0}
          onMouseDown={keepFocus}
        >
          <span aria-hidden="true">+{view.hidden.length}</span>
          <span className={styles.tooltip} aria-hidden="true">
            {overflowText}
          </span>
        </span>
      )}
    </div>
  );
}

function Avatar({ entry }: { entry: PresenceEntry }) {
  const tooltip = entry.isSelf ? `${entry.name.trim() || "You"} (you)` : entry.label;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- mousedown only keeps canvas focus
    <span
      className={styles.avatar}
      style={{ backgroundColor: entry.color, color: readableTextColor(entry.color) }}
      role="img"
      aria-label={tooltip}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable so keyboard users can reveal the name tooltip; aria-label already gives the name
      tabIndex={0}
      onMouseDown={keepFocus}
    >
      <span aria-hidden="true">{entry.initials}</span>
      <span className={styles.tooltip} aria-hidden="true">
        {tooltip}
      </span>
    </span>
  );
}
