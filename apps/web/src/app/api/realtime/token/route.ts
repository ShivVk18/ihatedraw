import { handler, json, parseJson } from "@/server/http";
import { requireDrawingAccess } from "@/server/services/access";
import { joinBoard } from "@/server/services/grants";
import { mintRealtimeToken } from "@/lib/auth/realtime-token";
import { realtimeTokenRequestSchema } from "@/server/contracts-local";

/**
 * A 10-minute token for the realtime server (document `board:<id>`). For the
 * owner device or a valid share grant; passing `shareToken` joins first.
 */
export const POST = handler(async ({ req, userId }) => {
  const { boardId, shareToken } = await parseJson(req, realtimeTokenRequestSchema);
  if (shareToken) await joinBoard(userId, boardId, shareToken);
  const role = await requireDrawingAccess(userId, boardId, "VIEWER");
  return json(await mintRealtimeToken(userId, boardId, role));
});
