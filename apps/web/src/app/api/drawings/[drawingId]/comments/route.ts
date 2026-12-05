import { createCommentSchema } from "@sketchdoc/core/contracts";
import { handler, json, parseJson } from "@/server/http";
import { createComment, listComments } from "@/server/services/collaboration";

type Ctx = RouteContext<"/api/drawings/[drawingId]/comments">;

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  return json(await listComments(userId, drawingId));
});

export const POST = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const body = await parseJson(req, createCommentSchema);
  return json(await createComment(userId, drawingId, body), 201);
});
