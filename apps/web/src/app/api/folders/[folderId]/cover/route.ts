import { handler, json, readBinary, redirectToSigned } from "@/server/http";
import { getFolderCoverUrl, removeFolderCover, setFolderCover } from "@/server/services/folders";
import { MAX_COVER_BYTES } from "@sketchdoc/core/contracts";

type Ctx = RouteContext<"/api/folders/[folderId]/cover">;

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { folderId } = await ctx.params;
  return redirectToSigned(await getFolderCoverUrl(userId, folderId));
});

/** Raw image bytes as the body; the content type is validated by the service. */
export const PUT = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { folderId } = await ctx.params;
  const mimeType = (req.headers.get("content-type") ?? "").split(";")[0].trim();
  const bytes = await readBinary(req, MAX_COVER_BYTES);
  return json(await setFolderCover(userId, folderId, { mimeType, bytes }));
});

export const DELETE = handler<Ctx>(async ({ ctx, userId }) => {
  const { folderId } = await ctx.params;
  return json(await removeFolderCover(userId, folderId));
});
