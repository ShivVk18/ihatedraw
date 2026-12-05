import { FolderPage } from "@/workspace/components/FolderPage";

export default async function Page({ params }: PageProps<"/folders/[folderId]">) {
  const { folderId } = await params;
  return <FolderPage folderId={folderId} />;
}
