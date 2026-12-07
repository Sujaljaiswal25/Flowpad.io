"use client";

import { Button } from "@/shared/ui/Button";
import { ErrorScreen } from "@/shared/ui/ErrorScreen";

/**
 * A route that failed to render (U8). Shows only Next's digest, never the message or stack;
 * nothing is logged here (Phase 6 adds reporting).
 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <ErrorScreen
      title="Something went wrong"
      digest={error.digest}
      actions={
        <>
          <Button onClick={reset}>Try again</Button>
          <Button href="/" variant="secondary">
            Go to home
          </Button>
        </>
      }
    >
      This page could not be shown. Your saved canvases are not affected.
    </ErrorScreen>
  );
}
