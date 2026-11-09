import type { Metadata } from "next";
import { AuthShell } from "@/features/auth/components/AuthShell";
import { SigninForm } from "@/features/auth/components/SigninForm";
import { isSessionExpired } from "@/features/auth/lib/auth-links";
import { safeNextPath } from "@/features/auth/lib/safe-next-path";

export const metadata: Metadata = {
  title: "Sign in",
};

export default async function SigninPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; reason?: string | string[] }>;
}) {
  const { next, reason } = await searchParams;
  return (
    <AuthShell>
      <SigninForm next={safeNextPath(next)} expired={isSessionExpired(reason)} />
    </AuthShell>
  );
}
