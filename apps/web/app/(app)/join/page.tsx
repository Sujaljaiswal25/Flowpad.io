import { redirect } from "next/navigation";
import { SIGNED_IN_HOME } from "@/features/auth/lib/route-rules";

export const dynamic = "force-dynamic";

// /join is what the join page leaves in the address bar once it has taken the token. A
// refresh or Back to it has nothing to join, so it goes to the dashboard (never retries).
export default function JoinWithoutToken() {
  redirect(SIGNED_IN_HOME);
}
