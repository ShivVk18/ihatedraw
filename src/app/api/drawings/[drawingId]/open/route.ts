import { handler, json } from "@/server/http";
import { markDrawingOpened } from "@/server/services/drawings";

type Ctx = RouteContext<"/api/drawings/[drawingId]/open">;

export const POST = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  return json(await markDrawingOpened(userId, drawingId));
});
