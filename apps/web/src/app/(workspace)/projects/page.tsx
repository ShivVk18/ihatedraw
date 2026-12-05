import type { Metadata } from "next";
import { ProjectsPage } from "@/workspace/components/CollectionPages";

export const metadata: Metadata = { title: "All projects" };

export default function Page() {
  return <ProjectsPage />;
}
