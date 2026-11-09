import { AppShell } from "@/features/shell";

// Signed-in pages with the app shell (top bar with the user menu). The editor and the join
// pages stay outside this group. Session and gate come from app/(app)/layout.tsx.
export default function ShellLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
