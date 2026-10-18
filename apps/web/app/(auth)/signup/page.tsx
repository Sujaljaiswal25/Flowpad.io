import type { Metadata } from "next";
import { SignupForm } from "../../../components/auth/SignupForm";
import { safeNextPath } from "../../../lib/auth/safe-next-path";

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
