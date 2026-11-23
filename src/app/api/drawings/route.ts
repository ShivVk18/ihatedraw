import { handler, json, parseJson } from "@/server/http";
import { createDrawing } from "@/server/services/drawings";
import { createDrawingSchema } from "@/lib/contracts";

export const POST = handler(async ({ req, userId }) => {
  const input = await parseJson(req, createDrawingSchema);
  return json(await createDrawing(userId, input), 201);
});
