import { AppError } from "@/server/errors";
import { handler, noContent, parseParam, readBinary } from "@/server/http";
import { getDrawingFile, putDrawingFile } from "@/server/services/drawings";
import { ALLOWED_FILE_MIME_TYPES, MAX_FILE_BYTES, fileIdSchema } from "@/lib/contracts";

type Ctx = RouteContext<"/api/drawings/[drawingId]/files/[fileId]">;

const isAllowedMime = (v: string): v is (typeof ALLOWED_FILE_MIME_TYPES)[number] =>
  (ALLOWED_FILE_MIME_TYPES as readonly string[]).includes(v);

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId, fileId } = await ctx.params;
  const file = await getDrawingFile(userId, drawingId, parseParam(fileId, fileIdSchema, "file id"));
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mimeType,
      // Excalidraw file ids are content hashes, so the bytes never change.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
});

/** Idempotent upload of one Excalidraw binary file (raw bytes as the body). */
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
