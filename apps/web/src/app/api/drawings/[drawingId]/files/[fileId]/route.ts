import { AppError } from "@/server/errors";
import { handler, noContent, parseParam, readBinary, redirectToSigned } from "@/server/http";
import { getDrawingFileUrl, putDrawingFile } from "@/server/services/drawings";
import { ALLOWED_FILE_MIME_TYPES, MAX_FILE_BYTES, fileIdSchema } from "@sketchdoc/core/contracts";

type Ctx = RouteContext<"/api/drawings/[drawingId]/files/[fileId]">;

const isAllowedMime = (v: string): v is (typeof ALLOWED_FILE_MIME_TYPES)[number] =>
  (ALLOWED_FILE_MIME_TYPES as readonly string[]).includes(v);

/** 302 to a short-lived signed URL for the file (owner or share-link holder). */
export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId, fileId } = await ctx.params;
  return redirectToSigned(await getDrawingFileUrl(userId, drawingId, parseParam(fileId, fileIdSchema, "file id")));
});

/**
 * Idempotent upload of one canvas binary file (raw bytes as the body), through the server.
 * On Vercel the body limit is 4.5 MB; larger files use POST /api/uploads (signed, direct).
 */
export const PUT = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId, fileId } = await ctx.params;
  const mimeType = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!isAllowedMime(mimeType)) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", `Unsupported file type: ${mimeType || "unknown"}`);
  }
  const bytes = await readBinary(req, MAX_FILE_BYTES);
  await putDrawingFile(userId, drawingId, {
    fileId: parseParam(fileId, fileIdSchema, "file id"),
    mimeType,
    bytes,
  });
  return noContent();
});
