/**
 * Realtime room auth (C's contract): `board:<id>` with a fresh token from
 * POST /api/realtime/token on every (re)connect.
 */
import type { RealtimeTokenDTO } from "@sketchdoc/core/contracts";

export interface RealtimeRoomAuth {
  documentName: string;
  token: () => Promise<string>;
}

export function realtimeAuth(drawingId: string): RealtimeRoomAuth {
  return {
    documentName: `board:${drawingId}`,
    token: async () => {
      const res = await fetch("/api/realtime/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drawingId }),
      });
      if (!res.ok) throw new Error(`Realtime token failed (${res.status})`);
      return ((await res.json()) as RealtimeTokenDTO).token;
    },
  };
}
