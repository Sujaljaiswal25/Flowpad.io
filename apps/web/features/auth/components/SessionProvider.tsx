"use client";

import type { PublicUser } from "@repo/common";
import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ApiError } from "@/shared/api/api";
import { api } from "@/shared/api/api-client";
import { SIGNIN_PATH, signinUrl } from "../lib/route-rules";
import { INITIAL_GUARD_STATE, onSessionRejected } from "../lib/session-guard";
import { signOutResult, type SignOutResult } from "../lib/sign-out-result";

export type SessionStatus = "loading" | "authenticated" | "unauthenticated" | "error";

type SessionValue = {
  user: PublicUser | null;
  status: SessionStatus;
  /**
   * POST /auth/signout, then /signin. "network" and "failed": the user stays signed in.
   * "rejected" (a 401): the session was already gone, so the loop guard takes over.
   */
  signOut: () => Promise<SignOutResult>;
  retry: () => void;
  /**
   * For a 401 from any signed-in API call: the session is gone. Same loop guard as a 401
   * from /auth/me (sign out once, redirect to /signin once per page load).
   */
  rejectSession: () => void;
};

const SessionContext = createContext<SessionValue | null>(null);

// Per page load (module state is reset by a full reload): sign out and redirect at most once.
let guardState = INITIAL_GUARD_STATE;

type State = { status: SessionStatus; user: PublicUser | null };

const LOADING: State = { status: "loading", user: null };

/** One GET /auth/me, as the state to show. Never throws. */
async function fetchSession(): Promise<State> {
  try {
    const { user } = await api.me();
    return { status: "authenticated", user };
  } catch (error) {
    const rejected = error instanceof ApiError && error.status === 401;
    return { status: rejected ? "unauthenticated" : "error", user: null };
  }
}

/**
 * Loads GET /auth/me once for the signed-in routes (app/(app)/layout.tsx only, never on
 * / or /draw). The user lives in memory only: nothing goes to localStorage.
 */
export function SessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<State>(LOADING);
  const [loadCount, setLoadCount] = useState(0);
  const signingOut = useRef(false);

  const handleRejected = useCallback(async () => {
    if (signingOut.current) return;
    const decision = onSessionRejected(guardState);
    guardState = decision.state;
    if (decision.signOut) await api.signout().catch(() => undefined);
    if (decision.redirect) {
      // expired: the sign-in page says "Your session expired" (U4).
      router.replace(
        signinUrl(window.location.pathname + window.location.search, { expired: true }),
      );
    }
  }, [router]);

  useEffect(() => {
    let current = true;
    void fetchSession().then(async (next) => {
      if (!current) return;
      setState(next);
      if (next.status === "unauthenticated") await handleRejected();
    });
    return () => {
      current = false;
    };
  }, [handleRejected, loadCount]);

  const rejectSession = useCallback(() => {
    setState({ status: "unauthenticated", user: null });
    void handleRejected();
  }, [handleRejected]);

  const retry = useCallback(() => {
    setState(LOADING);
    setLoadCount((count) => count + 1);
  }, []);

  // Back/forward cache: a restored page re-checks the session instead of showing stale data.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) retry();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [retry]);

  const signOut = useCallback(async (): Promise<SignOutResult> => {
    signingOut.current = true;
    try {
      await api.signout();
    } catch (error) {
      signingOut.current = false;
      const result = signOutResult(error);
      if (result === "rejected") rejectSession();
      return result;
    }
    setState({ status: "unauthenticated", user: null });
    router.replace(SIGNIN_PATH);
    return "ok";
  }, [router, rejectSession]);

  const value = useMemo(
    () => ({ user: state.user, status: state.status, signOut, retry, rejectSession }),
    [state, signOut, retry, rejectSession],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
