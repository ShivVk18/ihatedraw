import { handler, json, parseJson } from "@/server/http";
import { createUpload } from "@/server/services/uploads";
import { createUploadSchema } from "@/server/contracts-local";

/** Step 1 of a direct upload: returns a signed PUT (UploadTicketDTO). */
export const POST = handler(async ({ req, userId }) => {
  const input = await parseJson(req, createUploadSchema);
  return json(await createUpload(userId, input), 201);
});
