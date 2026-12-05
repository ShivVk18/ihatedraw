import { handler, json, parseJson } from "@/server/http";
import { createDrawing } from "@/server/services/drawings";
import { createBoardSchema } from "@/server/contracts-local";

export const POST = handler(async ({ req, userId }) => {
  const input = await parseJson(req, createBoardSchema);
  return json(await createDrawing(userId, input), 201);
});
