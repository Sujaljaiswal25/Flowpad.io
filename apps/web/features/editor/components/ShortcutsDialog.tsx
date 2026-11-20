"use client";

import { Fragment, useId, useState } from "react";
import { Button } from "@/shared/ui/Button";
import { Kbd } from "@/shared/ui/Kbd";
import { Modal } from "@/shared/ui/Modal";
import { isMacPlatform, platformKeys } from "../lib/platform-keys";
import { shortcutGroups } from "../lib/shortcut-groups";
import { useEditorStore } from "../store/editor-store-context";
import styles from "./ShortcutsDialog.module.css";

/** The platform string the Mac check reads (userAgentData where the browser has it). */
function currentPlatform(): string {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return nav.userAgentData?.platform ?? nav.platform ?? "";
}

/**
 * The keyboard shortcuts help (PRD ED-20): every SHORTCUTS entry the user's role may use,
 * plus the pointer gestures, in four groups. Keys show as Cmd, Option and Shift symbols on a
 * Mac and as Ctrl and Alt elsewhere. The caller returns focus when it closes (use-shortcuts-help).
 * Mounted only while open, in the client-only editor, so reading `navigator` here is safe.
 */
export function ShortcutsDialog({ onClose }: { onClose(): void }) {
  const canEdit = useEditorStore((state) => state.canEdit);
  const [mac] = useState(() => isMacPlatform(currentPlatform()));
  const idPrefix = useId();
  const groups = shortcutGroups(canEdit);

  return (
    <Modal
      title="Keyboard shortcuts"
      onClose={onClose}
      className={styles.dialog}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className={styles.groups}>
        {groups.map((group) => (
          <section key={group.id} aria-labelledby={`${idPrefix}-${group.id}`}>
            <h3 id={`${idPrefix}-${group.id}`} className={styles.heading}>
              {group.title}
            </h3>
            <ul className={styles.list}>
              {group.rows.map((row) => (
                <li key={row.id} className={styles.row}>
                  <span className={styles.label}>{row.label}</span>
                  <span className={styles.keys}>
                    {row.combos.map((combo, index) => (
                      <Fragment key={combo.id}>
                        {index > 0 && <span className={styles.or}>or</span>}
                        <span className={styles.combo}>
                          {combo.parts.map((part, partIndex) =>
                            "key" in part ? (
                              <Kbd key={partIndex}>{platformKeys([part.key], mac).join("")}</Kbd>
                            ) : (
                              <span key={partIndex} className={styles.text}>
                                {part.text}
                              </span>
                            ),
                          )}
                        </span>
                      </Fragment>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
