import { handler, json } from "@/server/http";
import { restoreDrawing } from "@/server/services/drawings";

type Ctx = RouteContext<"/api/drawings/[drawingId]/restore">;

export const POST = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  return json(await restoreDrawing(userId, drawingId));
});
