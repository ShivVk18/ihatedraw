import { handler, json, parseJson } from "@/server/http";
import { getSettings, updateSettings } from "@/server/services/user";
import { updateSettingsSchema } from "@sketchdoc/core/contracts";

export const GET = handler(async ({ userId }) => json(await getSettings(userId)));

export const PATCH = handler(async ({ req, userId }) => {
  const input = await parseJson(req, updateSettingsSchema);
  return json(await updateSettings(userId, input));
});
