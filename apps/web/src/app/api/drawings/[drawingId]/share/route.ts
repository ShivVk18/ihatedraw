import { z } from "zod";
import { upsertMemberSchema } from "@sketchdoc/core/contracts";
import { updateShareSchema } from "@/server/contracts-local";
import { handler, json, parseJson } from "@/server/http";
import {
  getShareSettings,
  removeDrawingMember,
  updateShareSettings,
  upsertDrawingMember,
} from "@/server/services/collaboration";

type Ctx = RouteContext<"/api/drawings/[drawingId]/share">;

const deleteMemberSchema = z.object({ memberId: z.string().min(1).max(64) });

export const GET = handler<Ctx>(async ({ ctx, userId }) => {
  const { drawingId } = await ctx.params;
  return json(await getShareSettings(userId, drawingId));
});

export const PATCH = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const body = await parseJson(req, updateShareSchema);
  return json(await updateShareSettings(userId, drawingId, body));
});

export const POST = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const body = await parseJson(req, upsertMemberSchema);
  return json(await upsertDrawingMember(userId, drawingId, body));
});

export const DELETE = handler<Ctx>(async ({ req, ctx, userId }) => {
  const { drawingId } = await ctx.params;
  const body = await parseJson(req, deleteMemberSchema);
  return json(await removeDrawingMember(userId, drawingId, body.memberId));
});
