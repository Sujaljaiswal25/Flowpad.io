"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { restoreFocus } from "../lib/help-focus";
import type { HelpOpener } from "../lib/help-focus";

/** Open state of the shortcuts dialog plus the focus rule of `restoreFocus`. */
export function useShortcutsHelp(): {
  open: boolean;
  show(opener: HelpOpener): void;
  close(): void;
} {
  const [open, setOpen] = useState(false);
  const opener = useRef<HelpOpener | null>(null);

  const show = useCallback((next: HelpOpener) => {
    opener.current = next;
    setOpen(true);
  }, []);
  const close = useCallback(() => setOpen(false), []);

  // After the modal unmounted (before that, focus is still inside it).
  useEffect(() => {
    if (open || !opener.current) return;
    restoreFocus(opener.current);
    opener.current = null;
  }, [open]);

  return { open, show, close };
}
