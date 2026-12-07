"use client";

import { useCallback, useEffect, useState } from "react";
import { useEditorStoreApi } from "../store/editor-store-context";
import { StatusMessage, type Status } from "@/shared/ui/StatusMessage";

/**
 * A short "View only" in a polite status area when a viewer tries an editing shortcut,
 * cut or paste. The store throttles it (READ_ONLY_HINT_INTERVAL_MS).
 */
export function ReadOnlyHint() {
  const store = useEditorStoreApi();
  const [status, setStatus] = useState<Status | null>(null);
  const dismiss = useCallback(() => setStatus(null), []);

  useEffect(
    () =>
      store.subscribe((state, previous) => {
        // A new object each time, so the hide timer restarts.
        if (state.readOnlyHints !== previous.readOnlyHints) {
          setStatus({ text: "View only", error: false, info: true });
        }
      }),
    [store],
  );

  return <StatusMessage status={status} onDismiss={dismiss} />;
}
