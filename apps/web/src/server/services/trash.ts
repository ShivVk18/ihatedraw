import "server-only";
import { db } from "@/server/db";
import type { FolderDeleteResultDTO, TrashDTO } from "@sketchdoc/core/contracts";
import { cleanupBlobs, lockTree, subtreeIds } from "./folders";
import { drawingMetaSelect, toDrawingMetaDTO, toFolderDTO } from "./mappers";

/** Everything the user put in the trash directly, newest first. */
export async function listTrash(ownerId: string): Promise<TrashDTO> {
  const [folders, drawings] = await Promise.all([
    db.folder.findMany({ where: { ownerId, deletedAt: { not: null } }, orderBy: { deletedAt: "desc" } }),
    db.drawing.findMany({
      where: { ownerId, deletedAt: { not: null } },
      select: drawingMetaSelect,
      orderBy: { deletedAt: "desc" },
    }),
  ]);
  const withCounts = await Promise.all(
    folders.map(async (f) => {
      const ids = await subtreeIds(db, f.id);
      const drawingCount = await db.drawing.count({ where: { folderId: { in: ids } } });
      return { ...toFolderDTO(f), deletedAt: f.deletedAt!.toISOString(), folderCount: ids.length - 1, drawingCount };
    }),
  );
  return {
    folders: withCounts,
    drawings: drawings.map((d) => ({ ...toDrawingMetaDTO(d), deletedAt: d.deletedAt!.toISOString() })),
  };
}

/** Permanently deletes everything in the trash (including trashed folders' contents). */
export async function emptyTrash(ownerId: string): Promise<FolderDeleteResultDTO> {
  const result = await db.$transaction(async (tx) => {
    await lockTree(tx, ownerId);
    const roots = await tx.folder.findMany({ where: { ownerId, deletedAt: { not: null } }, select: { id: true } });
    const folderIds = new Set<string>();
    for (const r of roots) for (const id of await subtreeIds(tx, r.id)) folderIds.add(id);
    const drawings = await tx.drawing.findMany({
      where: { ownerId, OR: [{ deletedAt: { not: null } }, { folderId: { in: [...folderIds] } }] },
      select: { id: true },
    });
    // Folder children and their drawings go via ON DELETE CASCADE.
    await tx.folder.deleteMany({ where: { ownerId, deletedAt: { not: null } } });
    await tx.drawing.deleteMany({ where: { ownerId, deletedAt: { not: null } } });
    return { deletedFolderIds: [...folderIds], deletedDrawingIds: drawings.map((d) => d.id) };
  });
  await cleanupBlobs(result.deletedFolderIds, result.deletedDrawingIds);
  return result;
}
