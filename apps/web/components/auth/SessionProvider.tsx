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
import { ApiError } from "../../lib/api";
import { api } from "../../lib/api-client";
import { signinUrl } from "../../lib/auth/route-rules";
import { INITIAL_GUARD_STATE, onSessionRejected } from "../../lib/auth/session-guard";

export type SessionStatus = "loading" | "authenticated" | "unauthenticated" | "error";

type SessionValue = {
  user: PublicUser | null;
  status: SessionStatus;
  /** Resolves false if the server could not be reached (the user stays signed in). */
  signOut: () => Promise<boolean>;
  retry: () => void;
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

  useEffect(() => {
    let current = true;
    void fetchSession().then(async (next) => {
      if (!current) return;
      setState(next);
      if (next.status !== "unauthenticated" || signingOut.current) return;
      const decision = onSessionRejected(guardState);
      guardState = decision.state;
      if (decision.signOut) await api.signout().catch(() => undefined);
      if (decision.redirect) {
        router.replace(signinUrl(window.location.pathname + window.location.search));
      }
    });
    return () => {
      current = false;
    };
  }, [router, loadCount]);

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

  const signOut = useCallback(async () => {
    signingOut.current = true;
    try {
      await api.signout();
    } catch {
      signingOut.current = false;
      return false;
    }
    setState({ status: "unauthenticated", user: null });
    router.replace("/");
    return true;
  }, [router]);

  const value = useMemo(
    () => ({ user: state.user, status: state.status, signOut, retry }),
    [state, signOut, retry],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error("useSession must be used inside SessionProvider");
  return value;
}
