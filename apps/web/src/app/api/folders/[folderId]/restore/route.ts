import { handler, json } from "@/server/http";
import { restoreFolder } from "@/server/services/folders";

type Ctx = RouteContext<"/api/folders/[folderId]/restore">;

export const POST = handler<Ctx>(async ({ ctx, userId }) => {
  const { folderId } = await ctx.params;
  return json(await restoreFolder(userId, folderId));
});
