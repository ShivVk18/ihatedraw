/**
 * Binary file (image) persistence for a drawing. Excalidraw keeps images as
 * data URLs in memory; we upload raw bytes once per file id and fetch them back
 * on open, so Postgres never stores image payloads.
 */
import type { BinaryFileData, BinaryFiles, DataURL } from "@excalidraw/excalidraw/types";
import type { FileId } from "@excalidraw/excalidraw/element/types";
import { api } from "@/lib/api-client";

async function dataUrlToBlob(dataURL: string, mimeType: string): Promise<Blob> {
  const blob = await (await fetch(dataURL)).blob();
  return blob.type === mimeType ? blob : new Blob([blob], { type: mimeType });
}

function blobToDataUrl(blob: Blob): Promise<DataURL> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as DataURL);
    reader.onerror = () => reject(reader.error ?? new Error("Could not read file"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Uploads files that the server doesn't have yet. `known` is updated in place
 * so each file is uploaded once. Only files referenced by `onlyIds` are sent.
 */
export async function uploadNewFiles(
  drawingId: string,
  files: BinaryFiles,
  known: Set<string>,
  onlyIds?: Set<string>,
): Promise<void> {
  for (const file of Object.values(files)) {
    if (known.has(file.id)) continue;
    if (onlyIds && !onlyIds.has(file.id)) continue;
    const blob = await dataUrlToBlob(file.dataURL, file.mimeType);
    await api.putFile(drawingId, file.id, blob);
    known.add(file.id);
  }
}

/** Loads a drawing's stored files in the shape Excalidraw expects. */
export async function loadFiles(drawingId: string, fileIds: string[]): Promise<BinaryFileData[]> {
  const results = await Promise.allSettled(
    fileIds.map(async (id): Promise<BinaryFileData> => {
      const res = await fetch(api.fileUrl(drawingId, id));
      if (!res.ok) throw new Error(`Failed to load file ${id}`);
      const blob = await res.blob();
      return {
        id: id as FileId,
        mimeType: blob.type as BinaryFileData["mimeType"],
        dataURL: await blobToDataUrl(blob),
        created: Date.now(),
      };
    }),
  );
  return results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
}
