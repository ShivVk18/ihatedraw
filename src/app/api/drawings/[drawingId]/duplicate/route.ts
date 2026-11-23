import { handler, json } from "@/server/http";
import { duplicateDrawing } from "@/server/services/drawings";

type Ctx = RouteContext<"/api/drawings/[drawingId]/duplicate">;

export const POST = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  return json(await duplicateDrawing(userId, drawingId), 201);
});
