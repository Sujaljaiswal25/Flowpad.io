"use client";

import type { Role } from "@repo/common";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { config } from "../../lib/config";
import { WsAdapter, type WsFatal } from "../../lib/sync/ws-adapter";
import { useSession } from "../auth/SessionProvider";
import { EditorLoader } from "../editor/EditorLoader";
import { StatusMessage, type Status } from "../editor/StatusMessage";
import { CanvasHeader } from "./CanvasHeader";
import { CanvasProblem } from "./CanvasProblem";
import { ThumbnailUploader } from "./ThumbnailUploader";

/** One open signed-in canvas: the editor on a WsAdapter, the header, notices and stops. */
export function CanvasSession({
  canvasId,
  title,
  role,
}: {
  canvasId: string;
  title: string;
  role: Role;
}) {
  const { rejectSession } = useSession();
  const [adapter] = useState(
    () =>
      new WsAdapter({
        canvasId,
        wsUrl: config.wsUrl,
        getTicket: async () => (await api.wsTicket()).ticket,
      }),
  );
  const [fatal, setFatal] = useState<WsFatal | null>(null);
  const [notice, setNotice] = useState<Status | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);

  useEffect(() => {
    const offNotice = adapter.subscribeNotice((text) => setNotice({ text, error: true }));
    const offFatal = adapter.subscribeFatal((reason) => {
      // The session's own sign-in redirect and loop guard (lib/auth/session-guard.ts).
      if (reason === "unauthenticated") rejectSession();
      else setFatal(reason);
    });
    return () => {
      offNotice();
      offFatal();
    };
  }, [adapter, rejectSession]);

  // Leaving with changes the server has not confirmed (saving, or offline with changes).
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (adapter.status !== "saving" && adapter.status !== "offline") return;
      if (!adapter.hasUnsavedChanges()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [adapter]);

  if (fatal === "forbidden") {
    return <CanvasProblem title="No access" text="You no longer have access to this canvas." />;
  }
  if (fatal === "not_found") {
    return <CanvasProblem title="Canvas deleted" text="This canvas was deleted." />;
  }

  return (
    <EditorLoader
      adapter={adapter}
      header={
        <>
          <CanvasHeader
            canvasId={canvasId}
            title={title}
            adapter={adapter}
            canShare={role === "OWNER"}
          />
          <ThumbnailUploader canvasId={canvasId} adapter={adapter} />
          <StatusMessage status={notice} onDismiss={dismissNotice} />
        </>
      }
    />
  );
}
