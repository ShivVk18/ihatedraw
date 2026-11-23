import type { Metadata } from "next";
import { RecentPage } from "@/workspace/components/CollectionPages";

export const metadata: Metadata = { title: "Recent" };

export default function Page() {
  return <RecentPage />;
}
