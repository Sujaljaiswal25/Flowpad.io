import type { Metadata } from "next";
import { SigninForm } from "../../../components/auth/SigninForm";
import { safeNextPath } from "../../../lib/auth/safe-next-path";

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
