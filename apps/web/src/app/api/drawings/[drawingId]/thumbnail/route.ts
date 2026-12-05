import { AppError } from "@/server/errors";
import { handler, json, readBinary, redirectToSigned } from "@/server/http";
import { getThumbnailUrl, putThumbnail } from "@/server/services/drawings";
import { MAX_THUMBNAIL_BYTES } from "@sketchdoc/core/contracts";

type Ctx = RouteContext<"/api/drawings/[drawingId]/thumbnail">;

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  return redirectToSigned(await getThumbnailUrl(userId, drawingId));
});

export const PUT = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  if (req.headers.get("content-type") !== "image/png") {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Thumbnail must be image/png");
  }
  const bytes = await readBinary(req, MAX_THUMBNAIL_BYTES);
  return json(await putThumbnail(userId, drawingId, bytes));
});
