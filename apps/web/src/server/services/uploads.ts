import "server-only";
import { randomUUID } from "node:crypto";
import { db } from "@/server/db";
import { AppError, badRequest, notFound } from "@/server/errors";
import { getBlobStore, storageKeys } from "@/server/storage/blob-store";
import type { CreateUploadInput, UploadCompleteDTO, UploadTicketDTO } from "@/server/contracts-local";
import { requireDrawingAccess } from "./access";
import { SIGNED_GET_SECONDS, linkBoardFile, setThumbnailAsset } from "./drawings";
import { COVER_EXT, requireFolder, setFolderCoverAsset } from "./folders";

const THUMB_EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

/**
 * Step 1 of a direct upload: checks access and limits (already validated by
 * createUploadSchema), records a PENDING asset and returns a signed PUT.
 */
export async function createUpload(userId: string, input: CreateUploadInput): Promise<UploadTicketDTO> {
  let ownerId: string;
  let storageKey: string;
  let drawingId: string | null = null;
  let folderId: string | null = null;

  if (input.purpose === "cover") {
    await requireFolder(userId, input.folderId!);
    ownerId = userId;
    folderId = input.folderId!;
    storageKey = storageKeys.cover(folderId, randomUUID(), COVER_EXT[input.mime] ?? "bin");
  } else {
    drawingId = input.drawingId!;
    await requireDrawingAccess(userId, drawingId, "EDITOR");
    ownerId = (await db.drawing.findUniqueOrThrow({ where: { id: drawingId }, select: { ownerId: true } })).ownerId;
    storageKey =
      input.purpose === "board-file"
        ? storageKeys.boardFile(drawingId, input.fileId!)
        : storageKeys.thumbnail(drawingId, randomUUID()).replace(/\.png$/, `.${THUMB_EXT[input.mime] ?? "png"}`);
  }

  const kind = input.purpose === "board-file" ? "BOARD_FILE" : input.purpose === "thumbnail" ? "THUMBNAIL" : "COVER";
  // Board files are content-addressed (fileId = content hash), so a re-upload reuses the row.
  const asset = await db.asset.upsert({
    where: { storageKey },
    create: { ownerId, drawingId, folderId, kind, storageKey, mime: input.mime, bytes: input.bytes, status: "PENDING" },
    update: { mime: input.mime, bytes: input.bytes },
  });
  const put = await getBlobStore().signPut(storageKey, { contentType: input.mime, contentLength: input.bytes });
  return { assetId: asset.id, ...put };
}

/**
 * Step 2: the browser PUT the bytes. Checks the stored object against what was
 * declared, marks the asset READY and links it to its board or folder.
 */
export async function completeUpload(userId: string, assetId: string): Promise<UploadCompleteDTO> {
  const asset = await db.asset.findUnique({ where: { id: assetId } });
  if (!asset) throw notFound("Upload");
  if (asset.drawingId) await requireDrawingAccess(userId, asset.drawingId, "EDITOR");
  else if (asset.folderId) await requireFolder(userId, asset.folderId);
  else throw notFound("Upload");

  const store = getBlobStore();
  const head = await store.head(asset.storageKey);
  if (!head) throw badRequest("The file was not uploaded");
  if (head.bytes !== asset.bytes) {
    throw badRequest(`Uploaded size ${head.bytes} does not match the declared ${asset.bytes} bytes`);
  }
  if (head.contentType && head.contentType.split(";")[0].trim() !== asset.mime) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Uploaded type does not match the declared type");
  }

  const url = await store.signGet(asset.storageKey, { contentType: asset.mime, expiresIn: SIGNED_GET_SECONDS });
  if (asset.kind === "BOARD_FILE") {
    const fileId = asset.storageKey.split("/").pop()!;
    await db.$transaction((tx) =>
      linkBoardFile(tx, asset.drawingId!, asset.ownerId, { fileId, storageKey: asset.storageKey, mime: asset.mime, bytes: asset.bytes }),
    );
    return { assetId, url };
  }
  await db.asset.update({ where: { id: assetId }, data: { status: "READY" } });
  if (asset.kind === "THUMBNAIL") return { assetId, url, drawing: await setThumbnailAsset(asset.drawingId!, assetId) };
  return { assetId, url, folder: await setFolderCoverAsset(asset.folderId!, assetId) };
}
