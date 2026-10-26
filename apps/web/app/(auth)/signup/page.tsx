import type { Metadata } from "next";
import { SignupForm } from "@/features/auth/components/SignupForm";
import { safeNextPath } from "@/features/auth/lib/safe-next-path";

export const metadata: Metadata = {
  title: "Sign up | Excalidraw Clone",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return <SignupForm next={safeNextPath(next)} />;
}
