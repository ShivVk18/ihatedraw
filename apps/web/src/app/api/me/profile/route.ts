import { handler, json, parseJson } from "@/server/http";
import { updateProfile } from "@/server/services/user";
import { updateUserProfileSchema } from "@/server/contracts-local";

/** Partial profile update; `onboarded: true` stamps onboardedAt. Returns UserProfileDTO. */
export const PATCH = handler(async ({ req, userId }) => {
  const input = await parseJson(req, updateUserProfileSchema);
  return json(await updateProfile(userId, input));
});
