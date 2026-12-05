import { handler, noContent } from "@/server/http";
import { trashDrawing } from "@/server/services/drawings";

type Ctx = RouteContext<"/api/drawings/[drawingId]/trash">;

export const POST = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  await trashDrawing(userId, drawingId);
  return noContent();
});
