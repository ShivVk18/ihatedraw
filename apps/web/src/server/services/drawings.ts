import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@outpost/db/client";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { blobKeys, getBlobStore } from "@/server/storage/blob-store";
import {
  EMPTY_SCENE,
  type DrawingDTO,
  type DrawingMetaDTO,
  type RestoreResultDTO,
  type SaveSceneResultDTO,
  type SceneData,
} from "@outpost/core/contracts";
import { logActivity, logDrawingEdited } from "./activity";
import { drawingMetaSelect, toDrawingDTO, toDrawingMetaDTO } from "./mappers";
import { hiddenFolderIds, isFolderLive, requireLiveFolder } from "./visibility";

type Tx = Prisma.TransactionClient;

const toJson = (scene: SceneData) => scene as unknown as Prisma.InputJsonValue;

async function requireDrawingMeta(ownerId: string, id: string, tx: Tx = db) {
  const drawing = await tx.drawing.findFirst({
    where: { id, ownerId },
    select: drawingMetaSelect,
  });
  if (!drawing) throw notFound("Drawing");
  return drawing;
}

/** Drawings that are not in the trash, directly or through their folder. */
export async function listDrawings(ownerId: string, tx: Tx = db): Promise<DrawingMetaDTO[]> {
  const [rows, hidden] = await Promise.all([
    tx.drawing.findMany({
      where: { ownerId, deletedAt: null },
      select: drawingMetaSelect,
      orderBy: { title: "asc" },
    }),
    hiddenFolderIds(ownerId, tx),
  ]);
  return rows.filter((d) => !d.folderId || !hidden.has(d.folderId)).map(toDrawingMetaDTO);
}

export async function createDrawing(
  ownerId: string,
  input: { title: string; folderId: string | null; sceneData?: SceneData; imported?: boolean },
): Promise<DrawingMetaDTO> {
  return db.$transaction(async (tx) => {
    if (input.folderId) await requireLiveFolder(ownerId, input.folderId, tx);
    const drawing = await tx.drawing.create({
      data: {
        title: input.title,
        folderId: input.folderId,
        ownerId,
        sceneData: toJson(input.sceneData ?? EMPTY_SCENE),
      },
      select: drawingMetaSelect,
    });
    await logActivity(ownerId, input.imported ? "DRAWING_IMPORTED" : "DRAWING_CREATED", {
      id: drawing.id,
      name: drawing.title,
    }, tx);
    return toDrawingMetaDTO(drawing);
  });
}

export async function getDrawing(ownerId: string, id: string): Promise<DrawingDTO> {
  const drawing = await db.drawing.findFirst({
    where: { id, ownerId },
    include: { files: { select: { fileId: true } } },
  });
  if (!drawing) throw notFound("Drawing");
  const inTrash =
    drawing.deletedAt !== null || (drawing.folderId !== null && (await isFolderLive(ownerId, drawing.folderId)) !== true);
  return { ...toDrawingDTO(drawing, drawing.files.map((f) => f.fileId)), inTrash };
}

export async function updateDrawing(
  ownerId: string,
  id: string,
  input: { title?: string; folderId?: string | null; isFavorite?: boolean },
): Promise<DrawingMetaDTO> {
  return db.$transaction(async (tx) => {
    const current = await requireDrawingMeta(ownerId, id, tx);
    const data: Prisma.DrawingUncheckedUpdateInput = {};
    const renamed = input.title !== undefined && input.title !== current.title;
    const moved = input.folderId !== undefined && input.folderId !== current.folderId;

    if (renamed) data.title = input.title;
    if (moved) {
      if (input.folderId) await requireLiveFolder(ownerId, input.folderId, tx);
      data.folderId = input.folderId;
    }
    if (input.isFavorite !== undefined) data.isFavorite = input.isFavorite;
    // Starring is not a content change: keep "last modified" stable.
    if (!renamed && !moved) data.updatedAt = current.updatedAt;

    const drawing = await tx.drawing.update({ where: { id }, data, select: drawingMetaSelect });
    const target = { id: drawing.id, name: drawing.title };
    if (renamed) await logActivity(ownerId, "DRAWING_RENAMED", target, tx);
    if (moved) await logActivity(ownerId, "DRAWING_MOVED", target, tx);
    return toDrawingMetaDTO(drawing);
  });
}

export async function markDrawingOpened(ownerId: string, id: string): Promise<DrawingMetaDTO> {
  const current = await requireDrawingMeta(ownerId, id);
  const drawing = await db.drawing.update({
    where: { id },
    data: { lastOpenedAt: new Date(), updatedAt: current.updatedAt },
    select: drawingMetaSelect,
  });
  return toDrawingMetaDTO(drawing);
}

/**
 * Persists a scene using optimistic concurrency: the write only applies if the
 * stored version still equals `baseVersion`, so an older/stale request can
 * never overwrite newer content.
 */
export async function saveScene(
  ownerId: string,
  id: string,
  input: { baseVersion: number; sceneData: SceneData; force?: boolean },
): Promise<SaveSceneResultDTO> {
  const where: Prisma.DrawingWhereInput = input.force
    ? { id, ownerId }
    : { id, ownerId, version: input.baseVersion };

  // The UPDATE holds the row lock until commit, so the read below observes
  // exactly the version this request produced.
  const saved = await db.$transaction(async (tx) => {
    const { count } = await tx.drawing.updateMany({
      where,
      data: { sceneData: toJson(input.sceneData), version: { increment: 1 } },
    });
    const current = await requireDrawingMeta(ownerId, id, tx);
    if (count === 0) {
      throw new AppError(409, "VERSION_CONFLICT", "This drawing was changed elsewhere", {
        currentVersion: current.version,
      });
    }
    return current;
  });

  await logDrawingEdited(ownerId, { id, name: saved.title });
  return { version: saved.version, updatedAt: saved.updatedAt.toISOString() };
}

export async function duplicateDrawing(ownerId: string, id: string): Promise<DrawingMetaDTO> {
  const source = await db.drawing.findFirst({ where: { id, ownerId }, include: { files: true } });
  if (!source) throw notFound("Drawing");

  const copy = await db.$transaction(async (tx) => {
    const created = await tx.drawing.create({
      data: {
        title: `${source.title} (copy)`.slice(0, 120),
        folderId: source.folderId,
        ownerId,
        sceneData: source.sceneData as Prisma.InputJsonValue,
      },
      select: drawingMetaSelect,
    });
    if (source.files.length > 0) {
      await tx.drawingFile.createMany({
        data: source.files.map((f) => ({
          drawingId: created.id,
          fileId: f.fileId,
          mimeType: f.mimeType,
          size: f.size,
          storageKey: blobKeys.file(created.id, f.fileId),
        })),
      });
    }
    await logActivity(ownerId, "DRAWING_DUPLICATED", { id: created.id, name: created.title }, tx);
    return created;
  });

  const store = getBlobStore();
  try {
    for (const f of source.files) await store.copy(f.storageKey, blobKeys.file(copy.id, f.fileId));
    if (source.thumbnailKey) {
      const key = blobKeys.thumbnail(copy.id, randomUUID());
      await store.copy(source.thumbnailKey, key);
      const updated = await db.drawing.update({
        where: { id: copy.id },
        data: { thumbnailKey: key },
        select: drawingMetaSelect,
      });
      return toDrawingMetaDTO(updated);
    }
  } catch (err) {
    // Roll back a half-copied drawing rather than leave one with missing images.
    await db.drawing.delete({ where: { id: copy.id } }).catch(() => undefined);
    await store.deletePrefix(blobKeys.drawingPrefix(copy.id)).catch(() => undefined);
    throw err;
  }
  return toDrawingMetaDTO(copy);
}

export async function trashDrawing(ownerId: string, id: string): Promise<void> {
  const drawing = await requireDrawingMeta(ownerId, id);
  if (drawing.deletedAt) return;
  await db.$transaction(async (tx) => {
    await tx.drawing.update({ where: { id }, data: { deletedAt: new Date(), updatedAt: drawing.updatedAt } });
    await logActivity(ownerId, "DRAWING_TRASHED", { id, name: drawing.title }, tx);
  });
}

/** Restores a drawing; if its folder is still in the trash it goes to the root. */
export async function restoreDrawing(ownerId: string, id: string): Promise<RestoreResultDTO> {
  return db.$transaction(async (tx) => {
    const current = await requireDrawingMeta(ownerId, id, tx);
    if (!current.deletedAt) throw notFound("Trashed drawing");
    const movedToRoot = current.folderId !== null && (await isFolderLive(ownerId, current.folderId, tx)) !== true;
    const drawing = await tx.drawing.update({
      where: { id },
      data: { deletedAt: null, updatedAt: current.updatedAt, ...(movedToRoot ? { folderId: null } : {}) },
      select: drawingMetaSelect,
    });
    await logActivity(ownerId, "DRAWING_RESTORED", { id, name: drawing.title }, tx);
    return { folders: [], drawings: [toDrawingMetaDTO(drawing)], movedToRoot };
  });
}

/** Permanently deletes a drawing and its blobs. */
export async function deleteDrawing(ownerId: string, id: string): Promise<void> {
  const drawing = await requireDrawingMeta(ownerId, id);
  await db.$transaction(async (tx) => {
    await tx.drawing.delete({ where: { id } });
    await logActivity(ownerId, "DRAWING_DELETED", { id, name: drawing.title }, tx);
  });
  await getBlobStore().deletePrefix(blobKeys.drawingPrefix(id)).catch(() => undefined);
}

/* ----------------------------------------------------------------------------
 * Binary files & thumbnails
 * ------------------------------------------------------------------------- */

export async function putDrawingFile(
  ownerId: string,
  drawingId: string,
  file: { fileId: string; mimeType: string; bytes: Uint8Array },
): Promise<void> {
  await requireDrawingMeta(ownerId, drawingId);
  const storageKey = blobKeys.file(drawingId, file.fileId);
  // Blob first, row second: a row must never point at a missing blob.
  await getBlobStore().put(storageKey, file.bytes);
  await db.drawingFile.upsert({
    where: { drawingId_fileId: { drawingId, fileId: file.fileId } },
    create: {
      drawingId,
      fileId: file.fileId,
      mimeType: file.mimeType,
      size: file.bytes.byteLength,
      storageKey,
    },
    update: { mimeType: file.mimeType, size: file.bytes.byteLength, storageKey },
  });
}

export async function getDrawingFile(
  ownerId: string,
  drawingId: string,
  fileId: string,
): Promise<{ bytes: Buffer; mimeType: string }> {
  const row = await db.drawingFile.findFirst({
    where: { drawingId, fileId, drawing: { ownerId } },
  });
  if (!row) throw notFound("File");
  const bytes = await getBlobStore().get(row.storageKey);
  if (!bytes) throw notFound("File");
  return { bytes, mimeType: row.mimeType };
}

export async function putThumbnail(
  ownerId: string,
  drawingId: string,
  png: Uint8Array,
): Promise<DrawingMetaDTO> {
  const current = await requireDrawingMeta(ownerId, drawingId);
  const store = getBlobStore();
  const key = blobKeys.thumbnail(drawingId, randomUUID());
  await store.put(key, png);
  const drawing = await db.drawing.update({
    where: { id: drawingId },
    data: { thumbnailKey: key, updatedAt: current.updatedAt },
    select: drawingMetaSelect,
  });
  if (current.thumbnailKey) await store.delete(current.thumbnailKey).catch(() => undefined);
  return toDrawingMetaDTO(drawing);
}

export async function getThumbnail(ownerId: string, drawingId: string): Promise<Buffer> {
  const drawing = await requireDrawingMeta(ownerId, drawingId);
  if (!drawing.thumbnailKey) throw notFound("Thumbnail");
  const bytes = await getBlobStore().get(drawing.thumbnailKey);
  if (!bytes) throw notFound("Thumbnail");
  return bytes;
}
