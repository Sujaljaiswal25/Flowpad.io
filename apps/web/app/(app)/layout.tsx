import { SessionGate } from "../../components/auth/SessionGate";
import { SessionProvider } from "../../components/auth/SessionProvider";

// Signed-in routes only. The session is never loaded on / or /draw (guests).
export default function SignedInLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <SessionGate>{children}</SessionGate>
    </SessionProvider>
  );
}
