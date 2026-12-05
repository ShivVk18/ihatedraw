import { handler, json, parseJson } from "@/server/http";
import { createFolder } from "@/server/services/folders";
import { createFolderSchema } from "@sketchdoc/core/contracts";

export const POST = handler(async ({ req, userId }) => {
  const input = await parseJson(req, createFolderSchema);
  return json(await createFolder(userId, input), 201);
});
