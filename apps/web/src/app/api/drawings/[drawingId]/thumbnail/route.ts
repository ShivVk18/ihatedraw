import { AppError } from "@/server/errors";
import { handler, json, readBinary, redirectToSigned } from "@/server/http";
import { getThumbnailOrSvg, putThumbnail } from "@/server/services/drawings";
import { MAX_THUMBNAIL_BYTES } from "@sketchdoc/core/contracts";

type Ctx = RouteContext<"/api/drawings/[drawingId]/thumbnail">;

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const res = await getThumbnailOrSvg(userId, drawingId);
  if (res.kind === "redirect") return redirectToSigned(res.url);
  return new Response(res.svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "private, max-age=60",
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
