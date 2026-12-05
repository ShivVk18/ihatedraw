import { handler, json, readBinary } from "@/server/http";
import { getFolderCover, removeFolderCover, setFolderCover } from "@/server/services/folders";
import { MAX_COVER_BYTES } from "@outpost/core/contracts";

type Ctx = RouteContext<"/api/folders/[folderId]/cover">;

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { folderId } = await ctx.params;
  const cover = await getFolderCover(userId, folderId);
  return new Response(new Uint8Array(cover.bytes), {
    headers: {
      "Content-Type": cover.mimeType,
      // URLs are versioned (?v=<key>), so they can be cached aggressively.
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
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
