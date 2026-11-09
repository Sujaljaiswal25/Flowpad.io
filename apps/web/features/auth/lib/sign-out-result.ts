import { ApiError } from "@/shared/api/api";

/**
 * What a sign-out attempt did: "ok" (signed out, going to /signin), "network" or "failed"
 * (still signed in: say so and stay), "rejected" (a 401: the session was already gone,
 * handled by the loop guard).
 */
export type SignOutResult = "ok" | "network" | "rejected" | "failed";

/** The result for an error thrown by POST /auth/signout. */
export function signOutResult(error: unknown): Exclude<SignOutResult, "ok"> {
  if (!(error instanceof ApiError)) return "failed";
  if (error.code === "NETWORK_ERROR") return "network";
  return error.status === 401 ? "rejected" : "failed";
}
