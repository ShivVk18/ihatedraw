import { handler, json, parseJson } from "@/server/http";
import { requireDrawingAccess } from "@/server/services/access";
import { mintRealtimeToken } from "@/lib/auth/realtime-token";
import { realtimeTokenRequestSchema } from "@/server/contracts-local";

/**
 * A 10-minute token for the realtime server (document `board:<id>`). For the
 * owner device or a valid share grant (call POST /api/drawings/:id/join first).
 */
export const POST = handler(async ({ req, userId }) => {
  const { drawingId } = await parseJson(req, realtimeTokenRequestSchema);
  const role = await requireDrawingAccess(userId, drawingId, "VIEWER");
  return json(await mintRealtimeToken(userId, drawingId, role));
});
