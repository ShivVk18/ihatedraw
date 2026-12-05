import { handler, json, parseJson } from "@/server/http";
import { deleteFolder, updateFolder } from "@/server/services/folders";
import { updateFolderSchema } from "@sketchdoc/core/contracts";

type Ctx = RouteContext<"/api/folders/[folderId]">;

export const PATCH = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { folderId } = await ctx.params;
  const input = await parseJson(req, updateFolderSchema);
  return json(await updateFolder(userId, folderId, input));
});

/** `?recursive=true` is required to delete a folder that has contents. */
export const DELETE = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { folderId } = await ctx.params;
  const recursive = new URL(req.url).searchParams.get("recursive") === "true";
  return json(await deleteFolder(userId, folderId, { recursive }));
});
