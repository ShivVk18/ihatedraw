import type { Metadata } from "next";
import { TrashPage } from "@/workspace/components/CollectionPages";

export const metadata: Metadata = { title: "Trash" };

export default function Page() {
  return <TrashPage />;
}
