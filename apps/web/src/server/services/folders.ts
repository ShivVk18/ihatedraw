import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@sketchdoc/db/client";
import { db } from "@/server/db";
import { AppError, badRequest, notFound } from "@/server/errors";
import { getBlobStore, storageKeys } from "@/server/storage/blob-store";
import type {
  DrawingMetaDTO,
  FolderColor,
  FolderDTO,
  FolderDeleteResultDTO,
  FolderIcon,
  RestoreResultDTO,
} from "@sketchdoc/core/contracts";
import { logActivity } from "./activity";
import { drawingMetaSelect, toDrawingMetaDTO, toFolderDTO } from "./mappers";
import { hiddenFolderIds, isFolderLive, requireLiveFolder } from "./visibility";

type Tx = Prisma.TransactionClient;

export async function requireFolder(ownerId: string, id: string, tx: Tx = db) {
  const folder = await tx.folder.findFirst({ where: { id, ownerId } });
  if (!folder) throw notFound("Folder");
  return folder;
}

/** Ids of `rootId` and all of its descendants. */
export async function subtreeIds(tx: Tx, rootId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE sub AS (
      SELECT id FROM "Folder" WHERE id = ${rootId}
      UNION ALL
      SELECT f.id FROM "Folder" f JOIN sub ON f."parentId" = sub.id
    )
    SELECT id FROM sub`;
  return rows.map((r) => r.id);
}

/**
 * Serialises structural changes (moves/deletes) per owner so two concurrent
 * moves can never produce a cycle (A→B while B→A).
 */
export async function lockTree(tx: Tx, ownerId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${ownerId}))) AS l`;
}

/** Folders that are not in (or inside) the trash. */
export async function listFolders(ownerId: string, tx: Tx = db): Promise<FolderDTO[]> {
  const [rows, hidden] = await Promise.all([
    tx.folder.findMany({ where: { ownerId }, orderBy: { name: "asc" } }),
    hiddenFolderIds(ownerId, tx),
  ]);
  return rows.filter((f) => !hidden.has(f.id)).map(toFolderDTO);
}

export async function createFolder(
  ownerId: string,
  input: { name: string; parentId: string | null; description?: string; color?: FolderColor; icon?: FolderIcon },
): Promise<FolderDTO> {
  return db.$transaction(async (tx) => {
    if (input.parentId) await requireLiveFolder(ownerId, input.parentId, tx);
    const folder = await tx.folder.create({
      data: {
        name: input.name,
        parentId: input.parentId,
        description: input.description ?? "",
        color: input.color,
        icon: input.icon,
        ownerId,
      },
    });
    await logActivity(ownerId, "FOLDER_CREATED", folder, tx);
    return toFolderDTO(folder);
  });
}

export async function updateFolder(
  ownerId: string,
  id: string,
  input: {
    name?: string;
    parentId?: string | null;
    description?: string;
    color?: FolderColor;
    icon?: FolderIcon;
    isPinned?: boolean;
  },
): Promise<FolderDTO> {
  return db.$transaction(async (tx) => {
    await lockTree(tx, ownerId);
    const current = await requireFolder(ownerId, id, tx);
    const data: Prisma.FolderUncheckedUpdateInput = {};

    if (input.name !== undefined && input.name !== current.name) data.name = input.name;
    if (input.description !== undefined && input.description !== current.description) data.description = input.description;
    if (input.color !== undefined && input.color !== current.color) data.color = input.color;
    if (input.icon !== undefined && input.icon !== current.icon) data.icon = input.icon;
    if (input.isPinned !== undefined && input.isPinned !== current.isPinned) data.isPinned = input.isPinned;

    if (input.parentId !== undefined && input.parentId !== current.parentId) {
      if (input.parentId !== null) {
        await requireLiveFolder(ownerId, input.parentId, tx);
        const descendants = await subtreeIds(tx, id);
        if (descendants.includes(input.parentId)) {
          throw badRequest("A folder cannot be moved into itself or one of its subfolders");
        }
      }
      data.parentId = input.parentId;
    }

    if (Object.keys(data).length === 0) return toFolderDTO(current);
    // Pinning is an organisational preference, not an edit: keep "last modified" stable.
    if (Object.keys(data).every((k) => k === "isPinned")) data.updatedAt = current.updatedAt;

    const folder = await tx.folder.update({ where: { id }, data });
    if (data.name !== undefined) await logActivity(ownerId, "FOLDER_RENAMED", folder, tx);
    if (data.parentId !== undefined) await logActivity(ownerId, "FOLDER_MOVED", folder, tx);
    return toFolderDTO(folder);
  });
}

/** Moves a folder (and, implicitly, everything inside it) to the trash. */
export async function trashFolder(ownerId: string, id: string): Promise<FolderDeleteResultDTO> {
  return db.$transaction(async (tx) => {
    await lockTree(tx, ownerId);
    if ((await isFolderLive(ownerId, id, tx)) !== true) throw notFound("Folder");
    const folder = await tx.folder.update({ where: { id }, data: { deletedAt: new Date() } });
    const folderIds = await subtreeIds(tx, id);
    const drawings = await tx.drawing.findMany({ where: { folderId: { in: folderIds } }, select: { id: true } });
    await logActivity(ownerId, "FOLDER_TRASHED", folder, tx);
    return { deletedFolderIds: folderIds, deletedDrawingIds: drawings.map((d) => d.id) };
  });
}

/**
 * Takes a folder out of the trash. If its parent is gone or still trashed the
 * folder is restored to the workspace root instead.
 */
export async function restoreFolder(ownerId: string, id: string): Promise<RestoreResultDTO> {
  return db.$transaction(async (tx) => {
    await lockTree(tx, ownerId);
    const current = await requireFolder(ownerId, id, tx);
    if (!current.deletedAt) throw notFound("Trashed folder");
    const parentLive = current.parentId ? await isFolderLive(ownerId, current.parentId, tx) : true;
    const movedToRoot = parentLive !== true;
    const folder = await tx.folder.update({
      where: { id },
      data: { deletedAt: null, ...(movedToRoot ? { parentId: null } : {}) },
    });
    await logActivity(ownerId, "FOLDER_RESTORED", folder, tx);

    const ids = new Set(await subtreeIds(tx, id));
    const hidden = await hiddenFolderIds(ownerId, tx);
    const visible = [...ids].filter((f) => !hidden.has(f));
    const [folders, drawings] = await Promise.all([
      tx.folder.findMany({ where: { id: { in: visible } } }),
      tx.drawing.findMany({
        where: { folderId: { in: visible }, deletedAt: null },
        select: drawingMetaSelect,
      }),
    ]);
    return {
      folders: folders.map(toFolderDTO),
      drawings: drawings.map(toDrawingMetaDTO) satisfies DrawingMetaDTO[],
      movedToRoot,
    };
  });
}

/**
 * Permanently deletes a folder. Non-empty folders are only deleted with
 * `recursive: true`, so a client bug can never silently wipe out a whole tree.
 */
export async function deleteFolder(
  ownerId: string,
  id: string,
  options: { recursive: boolean },
): Promise<FolderDeleteResultDTO> {
  const result = await db.$transaction(async (tx) => {
    await lockTree(tx, ownerId);
    const folder = await requireFolder(ownerId, id, tx);
    const folderIds = await subtreeIds(tx, id);
    const drawings = await tx.drawing.findMany({
      where: { folderId: { in: folderIds } },
      select: { id: true },
    });
    const drawingIds = drawings.map((d) => d.id);

    if (!options.recursive && (folderIds.length > 1 || drawingIds.length > 0)) {
      throw new AppError(409, "FOLDER_NOT_EMPTY", "Folder is not empty", {
        folderCount: folderIds.length - 1,
        drawingCount: drawingIds.length,
      });
    }

    // Children and drawings are removed by ON DELETE CASCADE.
    await tx.folder.delete({ where: { id } });
    await logActivity(ownerId, "FOLDER_DELETED", folder, tx);
    return { deletedFolderIds: folderIds, deletedDrawingIds: drawingIds };
  });

  await cleanupBlobs(result.deletedFolderIds, result.deletedDrawingIds);
  return result;
}

/**
 * Blob cleanup happens after the commit; an orphaned blob is harmless, a
 * missing one is not.
 */
export async function cleanupBlobs(folderIds: string[], drawingIds: string[]): Promise<void> {
  const store = getBlobStore();
  await Promise.allSettled([
    ...drawingIds.map((d) => store.deletePrefix(storageKeys.boardPrefix(d))),
    ...folderIds.map((f) => store.deletePrefix(storageKeys.folderPrefix(f))),
  ]);
}

/* ----------------------------------------------------------------------------
 * Cover images
 * ------------------------------------------------------------------------- */

export const COVER_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** Points the folder at a new READY cover asset and removes the old one. */
export async function setFolderCoverAsset(folderId: string, assetId: string | null): Promise<FolderDTO> {
  const current = await db.folder.findUniqueOrThrow({
    where: { id: folderId },
    select: { coverAsset: { select: { id: true, storageKey: true } } },
  });
  const folder = await db.folder.update({ where: { id: folderId }, data: { coverAssetId: assetId } });
  if (current.coverAsset && current.coverAsset.id !== assetId) {
    await db.asset.delete({ where: { id: current.coverAsset.id } }).catch(() => undefined);
    await getBlobStore().delete(current.coverAsset.storageKey).catch(() => undefined);
  }
  return toFolderDTO(folder);
}

export async function setFolderCover(
  ownerId: string,
  id: string,
  file: { mimeType: string; bytes: Uint8Array },
): Promise<FolderDTO> {
  const ext = COVER_EXT[file.mimeType];
  if (!ext) throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Cover must be a PNG, JPEG, WebP or GIF image");
  await requireFolder(ownerId, id);
  const key = storageKeys.cover(id, randomUUID(), ext);
  await getBlobStore().put(key, file.bytes, { contentType: file.mimeType });
  const asset = await db.asset.create({
    data: { ownerId, folderId: id, kind: "COVER", storageKey: key, mime: file.mimeType, bytes: file.bytes.byteLength, status: "READY" },
  });
  return setFolderCoverAsset(id, asset.id);
}

export async function removeFolderCover(ownerId: string, id: string): Promise<FolderDTO> {
  await requireFolder(ownerId, id);
  return setFolderCoverAsset(id, null);
}

/** A short-lived signed URL for the folder's cover (owner only: folders are never shared). */
export async function getFolderCoverUrl(ownerId: string, id: string): Promise<string> {
  const folder = await db.folder.findFirst({ where: { id, ownerId }, select: { coverAsset: true } });
  if (!folder) throw notFound("Folder");
  const asset = folder.coverAsset;
  if (!asset || asset.status !== "READY") throw notFound("Cover");
  return getBlobStore().signGet(asset.storageKey, { contentType: asset.mime, expiresIn: 600 });
}
