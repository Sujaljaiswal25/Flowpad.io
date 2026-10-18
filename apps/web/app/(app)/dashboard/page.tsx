import type { Metadata } from "next";
import { DashboardPlaceholder } from "../../../components/dashboard/DashboardPlaceholder";

export const metadata: Metadata = {
  title: "Dashboard | Excalidraw Clone",
};

export default function DashboardPage() {
  return <DashboardPlaceholder />;
}
