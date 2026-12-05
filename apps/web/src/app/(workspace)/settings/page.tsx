import type { Metadata } from "next";
import { SettingsPage } from "@/workspace/components/CollectionPages";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return <SettingsPage />;
}
