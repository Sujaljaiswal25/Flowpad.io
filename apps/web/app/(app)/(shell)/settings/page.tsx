import type { Metadata } from "next";
import { SettingsPage } from "@/features/settings/components/SettingsPage";

// The title never holds the user's name or email.
export const metadata: Metadata = {
  title: "Settings",
};

export default function SettingsRoute() {
  return <SettingsPage />;
}
