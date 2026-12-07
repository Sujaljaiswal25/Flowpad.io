"use client";

import { useCallback, useEffect, useState } from "react";
import { useEditorStoreApi } from "../store/editor-store-context";
import { StatusMessage, type Status } from "@/shared/ui/StatusMessage";

/**
 * The store's conflict notices (task 4.6) in a polite status area: a remote deletion ended a
 * gesture (or discarded a text edit), or undo/redo skipped someone else's change.
 */
export function ConflictNotice() {
  const store = useEditorStoreApi();
  const [status, setStatus] = useState<Status | null>(null);
  const dismiss = useCallback(() => setStatus(null), []);

  useEffect(
    () =>
      store.subscribe((state, previous) => {
        // A new object each time, so the hide timer restarts.
        if (state.notice && state.notice !== previous.notice) {
          setStatus({ text: state.notice.text, error: false, info: true });
        }
      }),
    [store],
  );

  return <StatusMessage status={status} onDismiss={dismiss} />;
}
