import { handler, json, parseJson } from "@/server/http";
import { joinBoard } from "@/server/services/grants";
import { joinBoardSchema } from "@/server/contracts-local";

type Ctx = RouteContext<"/api/drawings/[drawingId]/join">;

/** Opening an invite link: gives this device a share grant. Returns the board meta + role. */
export const POST = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const { shareToken } = await parseJson(req, joinBoardSchema);
  return json(await joinBoard(userId, drawingId, shareToken));
});
