import { NextResponse, type NextRequest } from "next/server";
import { readDeviceUserId, resolveDevice } from "@/lib/auth/device-cookie";

/**
 * Gives a browser its device cookie on the first page load, before the client
 * fires its parallel API calls. Without this, each of those first calls would
 * mint its own device user and the last Set-Cookie would win, orphaning boards
 * created by the others. A legacy `sketchai_uid` is upgraded here as well.
 * The user row itself is created by the first API call (`ensureUser`).
 */
export function proxy(request: NextRequest) {
  const found = readDeviceUserId(request.headers.get("cookie"));
  if (found?.source === "cookie") return NextResponse.next();

  const device = resolveDevice(request);
  // Let this same request's server render see the new cookie too.
  const headers = new Headers(request.headers);
  const signed = device.setCookie[0].split(";")[0];
  headers.set("cookie", [request.headers.get("cookie"), signed].filter(Boolean).join("; "));
  const res = NextResponse.next({ request: { headers } });
  for (const c of device.setCookie) res.headers.append("Set-Cookie", c);
  return res;
}

export const config = {
  // Pages only: API routes set the cookie themselves; skip static assets.
  matcher: ["/((?!api/|_next/|favicon|icon|.*\\.[a-z0-9]+$).*)"],
};
