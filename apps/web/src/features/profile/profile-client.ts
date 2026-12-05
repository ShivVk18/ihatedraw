/**
 * The one file that talks to the profile API (ADR-019: device user, no sign-in).
 * getMe → GET /api/me; updateProfile → PATCH /api/me/profile.
 */
import type { MeDTO, UpdateProfileInput, UserProfileDTO } from "./types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", credentials: "same-origin", ...init });
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${url} failed (${res.status})`);
  return (await res.json()) as T;
}

export const getMe = (): Promise<MeDTO> => call<MeDTO>("/api/me");

export const updateProfile = (input: UpdateProfileInput): Promise<UserProfileDTO> =>
  call<UserProfileDTO>("/api/me/profile", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
