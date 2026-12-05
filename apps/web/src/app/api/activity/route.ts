import { handler, json } from "@/server/http";
import { listActivity } from "@/server/services/activity";

export const GET = handler(async ({ req, userId }) => {
  const limit = Number(new URL(req.url).searchParams.get("limit") ?? "30");
  return json(await listActivity(userId, Number.isFinite(limit) ? limit : 30));
});
