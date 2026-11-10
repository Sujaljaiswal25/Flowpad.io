"use client";

import { useCallback, useRef, useState } from "react";
import { useSession } from "@/features/auth";
import type { SignOutResult } from "@/features/auth/lib/sign-out-result";
import type { Status } from "@/shared/ui/StatusMessage";
import { signOutMessage } from "../lib/sign-out";

/**
 * Sign-out rules shared by the user menu and the settings page (U5.1): one request at a
 * time (a second call while one runs does nothing), "ok" stays disabled while navigating
 * to /signin, "network" and "failed" show an error toast and stay signed in, a 401 is
 * handled by the session's loop guard (rejectSession in SessionProvider.signOut).
 * `run` resolves with the result, or null when ignored because one is already running.
 */
export function useSignOut() {
  const { signOut } = useSession();
  const [signingOut, setSigningOut] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const pending = useRef(false);

  const isPending = useCallback(() => pending.current, []);
  const clearStatus = useCallback(() => setStatus(null), []);

  const run = useCallback(async (): Promise<SignOutResult | null> => {
    if (pending.current) return null;
    pending.current = true;
    setSigningOut(true);
    setStatus(null);
    const result = await signOut();
    if (result === "ok") return result; // navigating to /signin; stay disabled
    pending.current = false;
    setSigningOut(false);
    const message = signOutMessage(result);
    if (message) setStatus({ text: message, error: true });
    return result;
  }, [signOut]);

  return { run, signingOut, isPending, status, clearStatus };
}
