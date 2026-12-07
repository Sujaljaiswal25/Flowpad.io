import type { Metadata } from "next";
import { Button } from "@/shared/ui/Button";
import { ErrorScreen } from "@/shared/ui/ErrorScreen";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <ErrorScreen
      title="Page not found"
      actions={
        <>
          <Button href="/">Go to home</Button>
          <Button href="/dashboard" variant="secondary">
            Your canvases
          </Button>
        </>
      }
    >
      This page does not exist or was moved.
    </ErrorScreen>
  );
}
