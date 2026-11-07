// Loop guard for a rejected session on a signed-in page. The page was only reachable
// because the proxy saw a session cookie (JavaScript cannot see it: it is httpOnly), so a
// 401 from /auth/me means that cookie is stale. Sign out once (clears it) and redirect to
// /signin once per page load, so a stale cookie can never bounce between the proxy's
// /signin -> /dashboard redirect and this one.

export type SessionGuardState = { readonly signedOut: boolean; readonly redirected: boolean };

export const INITIAL_GUARD_STATE: SessionGuardState = { signedOut: false, redirected: false };

export function onSessionRejected(state: SessionGuardState): {
  signOut: boolean;
  redirect: boolean;
  state: SessionGuardState;
} {
  return {
    signOut: !state.signedOut,
    redirect: !state.redirected,
    state: { signedOut: true, redirected: true },
  };
}
