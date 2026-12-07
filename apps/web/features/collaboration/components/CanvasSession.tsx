"use client";

import type { Role } from "@repo/common";
import { useRouter } from "next/navigation";
import { LayoutGrid, Settings } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/shared/api/api-client";
import { config } from "@/shared/config";
import { createLeaveGuard, fatalOutcome } from "../lib/members";
import { WsAdapter, type WsFatal } from "../sync/ws-adapter";
import { useSession } from "@/features/auth";
import { EditorLoader } from "@/features/workspace";
import { focusMainMenuTrigger, type MainMenuAccount } from "@/features/export";
import { signOutNeedsConfirm, useAccountMenu } from "@/features/shell";
import { StatusMessage, type Status } from "@/shared/ui/StatusMessage";
import { AiPanel } from "@/features/ai";
import { CanvasHeader } from "./CanvasHeader";
import { CanvasProblem } from "./CanvasProblem";
import { ThumbnailUploader } from "@/features/thumbnail";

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
  const { rejectSession, user } = useSession();
  const router = useRouter();
  const [leaveGuard] = useState(createLeaveGuard);
  const [adapter] = useState(
    () =>
      new WsAdapter({
        canvasId,
        wsUrl: config.wsUrl,
        getTicket: async () => (await api.wsTicket()).ticket,
      }),
  );
  /** Stops shown on this page ("unauthenticated" goes to sign-in instead). */
  const [fatal, setFatal] = useState<Exclude<WsFatal, "unauthenticated"> | null>(null);
  const [notice, setNotice] = useState<Status | null>(null);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const [aiOpen, setAiOpen] = useState(false);
  // Sign out from the main menu asks first while changes are not confirmed by the server:
  // the same rule as the beforeunload warning below (the menu saves open text before this).
  const { signOut, overlay: accountOverlay } = useAccountMenu({
    beforeSignOut: () => signOutNeedsConfirm(adapter.status, adapter.hasUnsavedChanges()),
    returnFocus: focusMainMenuTrigger,
  });
  const account: MainMenuAccount = [
    {
      kind: "link",
      href: "/dashboard",
      label: "Back to dashboard",
      icon: <LayoutGrid size={16} />,
    },
    { kind: "link", href: "/settings", label: "Settings", icon: <Settings size={16} /> },
    signOut,
  ];

  useEffect(() => {
    const offNotice = adapter.subscribeNotice((text, kind) =>
      setNotice({ text, error: kind === "error", info: kind === "info" }),
    );
    const offFatal = adapter.subscribeFatal((stopped) => {
      // While leaving, our own 4403 is expected: no "No access" panel.
      const reason = leaveGuard.filter(stopped);
      // The session's own sign-in redirect and loop guard (lib/auth/session-guard.ts).
      // TODO(hardening): unsent edits (offline, then a 401) are lost with the page: offer a
      // JSON download of the scene before going to sign-in (LLD 6.7).
      if (reason === "unauthenticated") rejectSession();
      else if (reason) setFatal(reason);
    });
    return () => {
      offNotice();
      offFatal();
    };
  }, [adapter, rejectSession, leaveGuard]);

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

  // Leave canvas (non-owners): the server also closes this user's sockets with 4403.
  const leave = async () => {
    if (!user) return;
    leaveGuard.start();
    try {
      await api.removeMember(canvasId, user.id);
    } catch (error) {
      const held = leaveGuard.failed();
      if (held && held !== "unauthenticated") setFatal(held);
      throw error;
    }
    leaveGuard.succeeded();
    adapter.dispose();
    router.replace("/dashboard");
  };

  const outcome = fatal ? fatalOutcome(fatal, role) : null;
  // The owner deleted the canvas (from another tab): back to the dashboard, no panel.
  useEffect(() => {
    if (outcome?.kind === "dashboard") router.replace("/dashboard");
  }, [outcome?.kind, router]);
  if (outcome?.kind === "panel") return <CanvasProblem title={outcome.title} text={outcome.text} />;
  if (outcome?.kind === "dashboard") return null;

  return (
    <EditorLoader
      adapter={adapter}
      account={account}
      header={
        <>
          <CanvasHeader
            canvasId={canvasId}
            title={title}
            adapter={adapter}
            pageRole={role}
            onLeave={leave}
            aiOpen={aiOpen}
            onAiToggle={() => setAiOpen((open) => !open)}
          />
          {/* Outside the canvas container; renders nothing for a viewer. Inserts on success. */}
          <AiPanel canvasId={canvasId} open={aiOpen} onClose={() => setAiOpen(false)} />
          <ThumbnailUploader canvasId={canvasId} adapter={adapter} />
          <StatusMessage status={notice} onDismiss={dismissNotice} />
          {accountOverlay}
        </>
      }
    />
  );
}
