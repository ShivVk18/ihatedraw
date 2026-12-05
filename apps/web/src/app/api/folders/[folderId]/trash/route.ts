import { handler, json } from "@/server/http";
import { trashFolder } from "@/server/services/folders";

type Ctx = RouteContext<"/api/folders/[folderId]/trash">;

/** Moves the folder (and everything inside it) to the trash. */
export const POST = handler<Ctx>(async ({ ctx, userId }) => {
  const { folderId } = await ctx.params;
  return json(await trashFolder(userId, folderId));
});
