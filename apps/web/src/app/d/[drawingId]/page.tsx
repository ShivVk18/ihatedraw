import { EditorShell } from "@/workspace/editor/EditorShell";

export default async function DrawingPage({ params }: PageProps<"/d/[drawingId]">) {
  const { drawingId } = await params;
  return <EditorShell key={drawingId} drawingId={drawingId} />;
}
