import { handler, json, parseJson } from "@/server/http";
import { saveScene } from "@/server/services/drawings";
import { saveSceneSchema } from "@sketchdoc/core/contracts";

type Ctx = RouteContext<"/api/drawings/[drawingId]/scene">;

/** Saves the scene. Responds 409 VERSION_CONFLICT if `baseVersion` is stale. */
export const PUT = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const input = await parseJson(req, saveSceneSchema);
  return json(await saveScene(userId, drawingId, input));
});
