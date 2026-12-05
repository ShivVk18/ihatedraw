import { handler, json } from "@/server/http";
import { getMe } from "@/server/services/user";

/** The device user and their onboarding profile (MeDTO). */
export const GET = handler(async ({ userId }) => json(await getMe(userId)));
