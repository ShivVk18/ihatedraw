import "server-only";
import { SignJWT } from "jose";
import type { BoardRole, RealtimeTokenDTO } from "@/server/contracts-local";

/** Lifetime of a realtime token. The provider fetches a new one on every (re)connect. */
export const REALTIME_TOKEN_SECONDS = 600;
const DEV_REALTIME_SECRET = "outpost-dev-realtime-secret";

export function realtimeSecret(): Uint8Array {
  const v = process.env.REALTIME_JWT_SECRET;
  if (!v && process.env.NODE_ENV === "production" && process.env.SKETCHDOC_ALLOW_DEV_SECRETS !== "1") {
    throw new Error("REALTIME_JWT_SECRET is not set");
  }
  return new TextEncoder().encode(v || DEV_REALTIME_SECRET);
}

/** HS256 JWT `{ sub, bid, role }` for document `board:<boardId>` (see apps/realtime/src/auth.ts). */
export async function mintRealtimeToken(userId: string, boardId: string, role: BoardRole): Promise<RealtimeTokenDTO> {
  const exp = Math.floor(Date.now() / 1000) + REALTIME_TOKEN_SECONDS;
  const token = await new SignJWT({ bid: boardId, role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(exp)
    .setAudience("sketchdoc-realtime")
    .sign(realtimeSecret());
  return {
    token,
    url: process.env.NEXT_PUBLIC_COLLAB_WS_URL ?? "ws://localhost:1234",
    documentName: `board:${boardId}`,
    role,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}
