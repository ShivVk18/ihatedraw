import { AppError } from "@/server/errors";
import { handler, json, readBinary } from "@/server/http";
import { getThumbnail, putThumbnail } from "@/server/services/drawings";
import { MAX_THUMBNAIL_BYTES } from "@outpost/core/contracts";

type Ctx = RouteContext<"/api/drawings/[drawingId]/thumbnail">;

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const bytes = await getThumbnail(userId, drawingId);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/png",
      // URLs are versioned (?v=<key>), so they can be cached aggressively.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
});

export const PUT = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  if (req.headers.get("content-type") !== "image/png") {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Thumbnail must be image/png");
  }
  const bytes = await readBinary(req, MAX_THUMBNAIL_BYTES);
  return json(await putThumbnail(userId, drawingId, bytes));
});
