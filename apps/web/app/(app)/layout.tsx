import { SessionGate } from "@/features/auth/components/SessionGate";
import { SessionProvider } from "@/features/auth/components/SessionProvider";

export const dynamic = "force-dynamic";

// Signed-in routes only. The session is never loaded on / or /draw (guests).
export default function SignedInLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <SessionGate>{children}</SessionGate>
    </SessionProvider>
  );
}
