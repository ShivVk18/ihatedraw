import { z } from "zod";
import { handler, json, parseParam } from "@/server/http";
import { completeUpload } from "@/server/services/uploads";

type Ctx = RouteContext<"/api/uploads/[assetId]/complete">;

/** Step 2 of a direct upload: verifies the stored bytes and links the asset. */
export const POST = handler<Ctx>(async ({ ctx, userId }) => {
  const { assetId } = await ctx.params;
  return json(await completeUpload(userId, parseParam(assetId, z.string().min(1).max(64), "asset id")));
});
