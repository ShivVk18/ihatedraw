import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

/**
 * Device identity (ADR-019: no sign-in). Each browser gets a user id in the
 * signed, HttpOnly `outpost_uid` cookie (`<userId>.<hmac>`). A device that still
 * has the old unsigned `sketchai_uid` cookie keeps its id: the first request
 * sets `outpost_uid` with the same id and expires the old cookie (ADR-008).
 */
export const DEVICE_COOKIE = "outpost_uid";
export const LEGACY_DEVICE_COOKIE = "sketchai_uid";

const USER_ID_RE = /^[A-Za-z0-9_-]{12,64}$/;
const MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const DEV_COOKIE_SECRET = "outpost-dev-cookie-secret";

function cookieSecret(): string {
  const v = process.env.COOKIE_SECRET;
  if (v) return v;
  if (process.env.NODE_ENV === "production" && process.env.OUTPOST_ALLOW_DEV_SECRETS !== "1") {
    throw new Error("COOKIE_SECRET is not set");
  }
  return DEV_COOKIE_SECRET;
}

function mac(userId: string): string {
  return createHmac("sha256", cookieSecret()).update(`device:${userId}`).digest("base64url");
}

export function signDeviceCookieValue(userId: string): string {
  return `${userId}.${mac(userId)}`;
}

/** Returns the user id if the value is `<id>.<valid hmac>`, else null. */
export function verifyDeviceCookieValue(value: string): string | null {
  const dot = value.lastIndexOf(".");
  if (dot <= 0) return null;
  const userId = value.slice(0, dot);
  if (!USER_ID_RE.test(userId)) return null;
  const expected = Buffer.from(mac(userId));
  const actual = Buffer.from(value.slice(dot + 1));
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? userId : null;
}

export function parseCookies(header: string | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) return out;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (out.has(name)) continue;
    try {
      out.set(name, decodeURIComponent(part.slice(eq + 1).trim()));
    } catch {
      // Malformed encoding: ignore this cookie.
    }
  }
  return out;
}

function cookieAttrs(maxAge: number): string {
  const secure = process.env.NODE_ENV === "production" && process.env.OUTPOST_INSECURE_COOKIES !== "1" ? "; Secure" : "";
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function deviceSetCookie(userId: string): string {
  return `${DEVICE_COOKIE}=${encodeURIComponent(signDeviceCookieValue(userId))}; ${cookieAttrs(MAX_AGE_SECONDS)}`;
}

export function expireLegacySetCookie(): string {
  return `${LEGACY_DEVICE_COOKIE}=; ${cookieAttrs(0)}`;
}

export type DeviceSource = "cookie" | "legacy" | "new";

/** Reads the device user id from a Cookie header; never creates one. */
export function readDeviceUserId(cookieHeader: string | null): { userId: string; source: "cookie" | "legacy" } | null {
  const cookies = parseCookies(cookieHeader);
  const signed = cookies.get(DEVICE_COOKIE);
  if (signed) {
    const userId = verifyDeviceCookieValue(signed);
    if (userId) return { userId, source: "cookie" };
  }
  const legacy = cookies.get(LEGACY_DEVICE_COOKIE);
  if (legacy && USER_ID_RE.test(legacy)) return { userId: legacy, source: "legacy" };
  return null;
}

export function newDeviceUserId(): string {
  return `u_${randomUUID().replace(/-/g, "")}`;
}

/**
 * Route handlers: the device user for this request, plus the Set-Cookie values
 * the response must carry (a new device, or a legacy cookie being upgraded).
 */
export function resolveDevice(req: Request): { userId: string; source: DeviceSource; setCookie: string[] } {
  const found = readDeviceUserId(req.headers.get("cookie"));
  if (found?.source === "cookie") return { userId: found.userId, source: "cookie", setCookie: [] };
  if (found?.source === "legacy") {
    return { userId: found.userId, source: "legacy", setCookie: [deviceSetCookie(found.userId), expireLegacySetCookie()] };
  }
  const userId = newDeviceUserId();
  return { userId, source: "new", setCookie: [deviceSetCookie(userId)] };
}

/**
 * Server Components / server actions: the device user id from the request
 * cookies, or null. Never creates a user (Server Components can't set cookies).
 */
export async function getDeviceUserId(headers?: Headers): Promise<string | null> {
  const h = headers ?? (await (await import("next/headers")).headers());
  return readDeviceUserId(h.get("cookie"))?.userId ?? null;
}
