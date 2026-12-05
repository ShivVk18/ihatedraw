import "server-only";
import { readDeviceUserId } from "./device-cookie";

export * from "./device-cookie";

/**
 * Server Components / server actions: the device user id from the request
 * cookies, or null. Never creates a user (Server Components can't set cookies).
 */
export async function getDeviceUserId(headers?: Headers): Promise<string | null> {
  const h = headers ?? (await (await import("next/headers")).headers());
  return readDeviceUserId(h.get("cookie"))?.userId ?? null;
}
