/**
 * Realtime room auth (C's contract). Behind NEXT_PUBLIC_REALTIME_TOKENS until
 * C's server lands: off → legacy `drawing:<id>` room with the share token;
 * on → `board:<id>` with a fresh token from POST /api/realtime/token on every
 * reconnect. TODO(agent/infra merge): drop the flag and the legacy branch.
 */
export interface RealtimeRoomAuth {
  documentName: string;
  token: string | null | (() => Promise<string>);
}

/** TODO(agent/infra merge): `RealtimeTokenDTO` from @outpost/core. */
interface RealtimeTokenDTO {
  token: string;
  url: string;
  documentName: string;
  role: string;
  expiresAt: string;
}

export const realtimeTokensEnabled = () => process.env.NEXT_PUBLIC_REALTIME_TOKENS === "1";

export function realtimeAuth(drawingId: string, shareToken: string | null | undefined): RealtimeRoomAuth {
  if (!realtimeTokensEnabled()) return { documentName: `drawing:${drawingId}`, token: shareToken ?? null };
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
