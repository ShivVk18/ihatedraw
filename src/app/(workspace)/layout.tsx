import { WorkspaceLayout } from "@/workspace/components/WorkspaceLayout";

export default function Layout({ children }: LayoutProps<"/">) {
  return <WorkspaceLayout>{children}</WorkspaceLayout>;
}
