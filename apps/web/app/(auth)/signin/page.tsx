import type { Metadata } from "next";
import { SigninForm } from "@/features/auth/components/SigninForm";
import { safeNextPath } from "@/features/auth/lib/safe-next-path";

export const metadata: Metadata = {
  title: "Sign in | Excalidraw Clone",
};

export default async function SigninPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  return <SigninForm next={safeNextPath(next)} />;
}
