import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@sketchdoc/db/client";
import { db } from "@/server/db";
import { AppError, notFound } from "@/server/errors";
import { getBlobStore, storageKeys } from "@/server/storage/blob-store";
import {
  EMPTY_SCENE,
  type RestoreResultDTO,
  type SaveSceneResultDTO,
  type SceneData,
} from "@sketchdoc/core/contracts";
import {
  modeForUseCase,
  useCaseSchema,
  type BoardDTO,
  type BoardMetaDTO,
  type BoardMode,
  type BoardRole,
  type Language,
} from "@/server/contracts-local";
import { requireDrawingAccess } from "./access";
import { logActivity, logDrawingEdited } from "./activity";
import { drawingMetaSelect, toDrawingDTO, toDrawingMetaDTO } from "./mappers";
import { hiddenFolderIds, isFolderLive, requireLiveFolder } from "./visibility";
import type { AppState, CanvasElement } from "@sketchdoc/core/canvas-types";
import { renderSceneToSvgString } from "@/drawing/vector-renderer";

type Tx = Prisma.TransactionClient;

const toJson = (scene: SceneData) => scene as unknown as Prisma.InputJsonValue;

/** Signed download URLs live 10 minutes; redirects are cached for 5. */
export const SIGNED_GET_SECONDS = 600;

async function requireDrawingMeta(ownerId: string, id: string, tx: Tx = db) {
  const drawing = await tx.drawing.findFirst({
    where: { id, ownerId },
    select: drawingMetaSelect,
  });
  if (!drawing) throw notFound("Drawing");
  return drawing;
}

/** Drawings that are not in the trash, directly or through their folder. */
export async function listDrawings(ownerId: string, tx: Tx = db): Promise<BoardMetaDTO[]> {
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

async function defaultModeFor(ownerId: string, tx: Tx): Promise<BoardMode> {
  const user = await tx.user.findUnique({ where: { id: ownerId }, select: { useCase: true } });
  const useCase = useCaseSchema.safeParse(user?.useCase);
  return modeForUseCase(useCase.success ? useCase.data : null);
}

export async function createDrawing(
  ownerId: string,
  input: {
    title: string;
    folderId: string | null;
    sceneData?: SceneData;
    imported?: boolean;
    mode?: BoardMode;
    field?: string | null;
    language?: Language;
  },
): Promise<BoardMetaDTO> {
  return db.$transaction(async (tx) => {
    if (input.folderId) await requireLiveFolder(ownerId, input.folderId, tx);
    const drawing = await tx.drawing.create({
      data: {
        title: input.title,
        folderId: input.folderId,
        ownerId,
        sceneData: toJson(input.sceneData ?? EMPTY_SCENE),
        mode: input.mode ?? (await defaultModeFor(ownerId, tx)),
        field: input.field ?? null,
        language: input.language,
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

/**
 * The full board for its owner or a device with a valid share grant. For a
 * grant holder the owner's organisation (folder, favourite) is not exposed.
 */
export async function getDrawing(userId: string, id: string): Promise<BoardDTO> {
  const role = await requireDrawingAccess(userId, id, "VIEWER");
  const drawing = await db.drawing.findUnique({
    where: { id },
    include: { files: { select: { fileId: true } } },
  });
  if (!drawing) throw notFound("Drawing");
  const dto = toDrawingDTO(drawing, drawing.files.map((f) => f.fileId));
  if (role !== "OWNER") return { ...dto, folderId: null, isFavorite: false, inTrash: false, role };
  const inTrash =
    drawing.deletedAt !== null ||
    (drawing.folderId !== null && (await isFolderLive(userId, drawing.folderId)) !== true);
  return { ...dto, inTrash, role };
}

export async function updateDrawing(
  ownerId: string,
  id: string,
  input: {
    title?: string;
    folderId?: string | null;
    isFavorite?: boolean;
    mode?: BoardMode;
    field?: string | null;
    language?: Language;
  },
): Promise<BoardMetaDTO> {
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
    if (input.mode !== undefined) data.mode = input.mode;
    if (input.field !== undefined) data.field = input.field;
    if (input.language !== undefined) data.language = input.language;
    // Starring or changing the mode is not a content change: keep "last modified" stable.
    if (!renamed && !moved) data.updatedAt = current.updatedAt;

    const drawing = await tx.drawing.update({ where: { id }, data, select: drawingMetaSelect });
    const target = { id: drawing.id, name: drawing.title };
    if (renamed) await logActivity(ownerId, "DRAWING_RENAMED", target, tx);
    if (moved) await logActivity(ownerId, "DRAWING_MOVED", target, tx);
    return toDrawingMetaDTO(drawing);
  });
}

/** Owner: stamps the board's lastOpenedAt. Grant holder: stamps the grant's. */
export async function markDrawingOpened(userId: string, id: string): Promise<BoardMetaDTO & { role: BoardRole }> {
  const role = await requireDrawingAccess(userId, id, "VIEWER");
  if (role !== "OWNER") {
    await db.shareGrant.update({ where: { drawingId_userId: { drawingId: id, userId } }, data: { lastOpenedAt: new Date() } });
    const meta = await db.drawing.findUniqueOrThrow({ where: { id }, select: drawingMetaSelect });
    return { ...toDrawingMetaDTO(meta), folderId: null, isFavorite: false, role };
  }
  const current = await requireDrawingMeta(userId, id);
  const drawing = await db.drawing.update({
    where: { id },
    data: { lastOpenedAt: new Date(), updatedAt: current.updatedAt },
    select: drawingMetaSelect,
  });
  return { ...toDrawingMetaDTO(drawing), role };
}

/**
 * Persists a scene using optimistic concurrency: the write only applies if the
 * stored version still equals `baseVersion`, so an older/stale request can
 * never overwrite newer content. Owners and share-link editors may save.
 */
export async function saveScene(
  userId: string,
  id: string,
  input: { baseVersion: number; sceneData: SceneData; force?: boolean },
): Promise<SaveSceneResultDTO> {
  await requireDrawingAccess(userId, id, "EDITOR");
  const where: Prisma.DrawingWhereInput = input.force ? { id } : { id, version: input.baseVersion };

  // The UPDATE holds the row lock until commit, so the read below observes
  // exactly the version this request produced.
  const saved = await db.$transaction(async (tx) => {
    const { count } = await tx.drawing.updateMany({
      where,
      data: { sceneData: toJson(input.sceneData), version: { increment: 1 } },
    });
    const current = await tx.drawing.findUnique({ where: { id }, select: drawingMetaSelect });
    if (!current) throw notFound("Drawing");
    if (count === 0) {
      throw new AppError(409, "VERSION_CONFLICT", "This drawing was changed elsewhere", {
        currentVersion: current.version,
      });
    }
    return current;
  });

  // Edits always show in the owner's activity feed.
  await logDrawingEdited(saved.ownerId, { id, name: saved.title });
  return { version: saved.version, updatedAt: saved.updatedAt.toISOString() };
}

export async function duplicateDrawing(ownerId: string, id: string): Promise<BoardMetaDTO> {
  const source = await db.drawing.findFirst({
    where: { id, ownerId },
    include: { files: { include: { asset: true } }, thumbnailAsset: true },
  });
  if (!source) throw notFound("Drawing");

  const store = getBlobStore();
  const copy = await db.drawing.create({
    data: {
      title: `${source.title} (copy)`.slice(0, 120),
      folderId: source.folderId,
      ownerId,
      sceneData: source.sceneData as Prisma.InputJsonValue,
      mode: source.mode,
      field: source.field,
      language: source.language,
    },
    select: drawingMetaSelect,
  });

  try {
    // Blobs first, rows second: a row must never point at a missing blob.
    for (const f of source.files) {
      const key = storageKeys.boardFile(copy.id, f.fileId);
      await store.copy(f.asset.storageKey, key);
      const asset = await db.asset.create({
        data: { ownerId, drawingId: copy.id, kind: "BOARD_FILE", storageKey: key, mime: f.asset.mime, bytes: f.asset.bytes, status: "READY" },
      });
      await db.drawingFile.create({ data: { drawingId: copy.id, fileId: f.fileId, assetId: asset.id } });
    }
    let result = copy;
    if (source.thumbnailAsset) {
      const key = storageKeys.thumbnail(copy.id, randomUUID());
      await store.copy(source.thumbnailAsset.storageKey, key);
      const asset = await db.asset.create({
        data: { ownerId, drawingId: copy.id, kind: "THUMBNAIL", storageKey: key, mime: source.thumbnailAsset.mime, bytes: source.thumbnailAsset.bytes, status: "READY" },
      });
      result = await db.drawing.update({
        where: { id: copy.id },
        data: { thumbnailAssetId: asset.id },
        select: drawingMetaSelect,
      });
    }
    await logActivity(ownerId, "DRAWING_DUPLICATED", { id: copy.id, name: copy.title });
    return toDrawingMetaDTO(result);
  } catch (err) {
    // Roll back a half-copied drawing rather than leave one with missing images.
    await db.drawing.delete({ where: { id: copy.id } }).catch(() => undefined);
    await store.deletePrefix(storageKeys.boardPrefix(copy.id)).catch(() => undefined);
    throw err;
  }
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
  await getBlobStore().deletePrefix(storageKeys.boardPrefix(id)).catch(() => undefined);
}

/* ----------------------------------------------------------------------------
 * Binary files & thumbnails (proxied through the server; signed uploads are in ./uploads)
 * ------------------------------------------------------------------------- */

/** Records an uploaded canvas file: READY asset + DrawingFile row. */
export async function linkBoardFile(
  tx: Tx,
  drawingId: string,
  ownerId: string,
  file: { fileId: string; storageKey: string; mime: string; bytes: number },
): Promise<string> {
  const asset = await tx.asset.upsert({
    where: { storageKey: file.storageKey },
    create: { ownerId, drawingId, kind: "BOARD_FILE", storageKey: file.storageKey, mime: file.mime, bytes: file.bytes, status: "READY" },
    update: { mime: file.mime, bytes: file.bytes, status: "READY" },
  });
  await tx.drawingFile.upsert({
    where: { drawingId_fileId: { drawingId, fileId: file.fileId } },
    create: { drawingId, fileId: file.fileId, assetId: asset.id },
    update: { assetId: asset.id },
  });
  return asset.id;
}

export async function putDrawingFile(
  userId: string,
  drawingId: string,
  file: { fileId: string; mimeType: string; bytes: Uint8Array },
): Promise<void> {
  await requireDrawingAccess(userId, drawingId, "EDITOR");
  const { ownerId } = await db.drawing.findUniqueOrThrow({ where: { id: drawingId }, select: { ownerId: true } });
  const storageKey = storageKeys.boardFile(drawingId, file.fileId);
  // Blob first, row second: a row must never point at a missing blob.
  await getBlobStore().put(storageKey, file.bytes, { contentType: file.mimeType });
  await db.$transaction((tx) =>
    linkBoardFile(tx, drawingId, ownerId, { fileId: file.fileId, storageKey, mime: file.mimeType, bytes: file.bytes.byteLength }),
  );
}

/** A short-lived signed URL for one canvas file (owner or grant holder). */
export async function getDrawingFileUrl(userId: string, drawingId: string, fileId: string): Promise<string> {
  await requireDrawingAccess(userId, drawingId, "VIEWER");
  const row = await db.drawingFile.findUnique({
    where: { drawingId_fileId: { drawingId, fileId } },
    include: { asset: true },
  });
  if (!row || row.asset.status !== "READY") throw notFound("File");
  return getBlobStore().signGet(row.asset.storageKey, { contentType: row.asset.mime, expiresIn: SIGNED_GET_SECONDS });
}

/** Points the board at a new READY thumbnail asset and removes the old one. */
export async function setThumbnailAsset(drawingId: string, assetId: string): Promise<BoardMetaDTO> {
  const current = await db.drawing.findUniqueOrThrow({
    where: { id: drawingId },
    select: { updatedAt: true, thumbnailAsset: { select: { id: true, storageKey: true } } },
  });
  const drawing = await db.drawing.update({
    where: { id: drawingId },
    data: { thumbnailAssetId: assetId, updatedAt: current.updatedAt },
    select: drawingMetaSelect,
  });
  if (current.thumbnailAsset && current.thumbnailAsset.id !== assetId) {
    await db.asset.delete({ where: { id: current.thumbnailAsset.id } }).catch(() => undefined);
    await getBlobStore().delete(current.thumbnailAsset.storageKey).catch(() => undefined);
  }
  return toDrawingMetaDTO(drawing);
}

export async function putThumbnail(userId: string, drawingId: string, png: Uint8Array): Promise<BoardMetaDTO> {
  await requireDrawingAccess(userId, drawingId, "EDITOR");
  const { ownerId } = await db.drawing.findUniqueOrThrow({ where: { id: drawingId }, select: { ownerId: true } });
  const key = storageKeys.thumbnail(drawingId, randomUUID());
  await getBlobStore().put(key, png, { contentType: "image/png" });
  const asset = await db.asset.create({
    data: { ownerId, drawingId, kind: "THUMBNAIL", storageKey: key, mime: "image/png", bytes: png.byteLength, status: "READY" },
  });
  return setThumbnailAsset(drawingId, asset.id);
}

export async function getThumbnailUrl(userId: string, drawingId: string): Promise<string> {
  await requireDrawingAccess(userId, drawingId, "VIEWER");
  const drawing = await db.drawing.findUnique({ where: { id: drawingId }, select: { thumbnailAsset: true } });
  const asset = drawing?.thumbnailAsset;
  if (!asset || asset.status !== "READY") throw notFound("Thumbnail");
  return getBlobStore().signGet(asset.storageKey, { contentType: asset.mime, expiresIn: SIGNED_GET_SECONDS });
}

export async function getThumbnailOrSvg(
  userId: string,
  drawingId: string,
): Promise<{ kind: "redirect"; url: string } | { kind: "svg"; svg: string }> {
  await requireDrawingAccess(userId, drawingId, "VIEWER");
  const drawing = await db.drawing.findUnique({
    where: { id: drawingId },
    select: { thumbnailAsset: true, sceneData: true },
  });
  if (!drawing) throw notFound("Thumbnail");

  const asset = drawing.thumbnailAsset;
  const store = getBlobStore();
  if (asset && asset.status === "READY") {
    const exists = store.driver === "r2" || (await store.head(asset.storageKey)) !== null;
    if (exists) {
      return {
        kind: "redirect",
        url: await store.signGet(asset.storageKey, { contentType: asset.mime, expiresIn: SIGNED_GET_SECONDS }),
      };
    }
  }

  // Ephemeral filesystem fallback (e.g. serverless cold starts): render vector SVG from persisted sceneData.
  const raw = drawing.sceneData as { elements?: CanvasElement[]; appState?: Partial<AppState> } | null;
  const elements = (raw?.elements ?? []).filter((e) => e && !e.isDeleted);
  if (elements.length === 0) throw notFound("Thumbnail");
  const svg = renderSceneToSvgString(
    elements,
    { ...(raw?.appState ?? {}), exportBackground: false },
    {},
    { padding: 24, background: false },
  );
  return { kind: "svg", svg };
}
