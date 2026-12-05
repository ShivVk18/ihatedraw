import { handler, json, noContent, parseJson } from "@/server/http";
import { deleteDrawing, getDrawing, updateDrawing } from "@/server/services/drawings";
import { updateDrawingSchema } from "@outpost/core/contracts";

type Ctx = RouteContext<"/api/drawings/[drawingId]">;

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  return json(await getDrawing(userId, drawingId));
});

export const PATCH = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const input = await parseJson(req, updateDrawingSchema);
  return json(await updateDrawing(userId, drawingId, input));
});

export const DELETE = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  await deleteDrawing(userId, drawingId);
  return noContent();
});
