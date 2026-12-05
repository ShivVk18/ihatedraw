import { deviceSetCookie } from "@/lib/auth/device";

/**
 * Dev only: makes this browser the seeded "Demo" device user (see packages/db/prisma/seed.ts).
 * 404 in production unless SKETCHDOC_DEV_ROUTES=1.
 */
const SEED_DEMO_USER_ID = "u_seed_demo_device_0001";

export function GET(req: Request): Response {
  if (process.env.NODE_ENV === "production" && process.env.SKETCHDOC_DEV_ROUTES !== "1") {
    return new Response(null, { status: 404 });
  }
  const as = new URL(req.url).searchParams.get("as") === "guest" ? "u_seed_guest_device_0002" : SEED_DEMO_USER_ID;
  return new Response(null, { status: 302, headers: { Location: "/", "Set-Cookie": deviceSetCookie(as) } });
}
