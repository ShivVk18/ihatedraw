/**
 * Typed stand-in for C's device-user profile API (`GET /api/me`,
 * `PATCH /api/me/profile`). Stores the profile in localStorage.
 * TODO(agent/infra merge): delete; profile-client.ts switches to the real API.
 */
import { EMPTY_PROFILE, type MeDTO, type UpdateProfileInput, type UserProfileDTO } from "./types";

const KEY = "outpost:profile-mock";
const ID_KEY = "outpost:device-id-mock";

function read(): UserProfileDTO {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? { ...EMPTY_PROFILE, ...(JSON.parse(raw) as Partial<UserProfileDTO>) } : { ...EMPTY_PROFILE };
  } catch {
    return { ...EMPTY_PROFILE };
  }
}

export async function getMeMock(): Promise<MeDTO> {
  let id = window.localStorage.getItem(ID_KEY);
  if (!id) {
    id = `dev_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(ID_KEY, id);
  }
  return { id, profile: read() };
}

export async function updateProfileMock(input: UpdateProfileInput): Promise<UserProfileDTO> {
  const { onboarded, ...rest } = input;
  const current = read();
  const next: UserProfileDTO = {
    ...current,
    ...rest,
    onboardedAt: onboarded ? (current.onboardedAt ?? new Date().toISOString()) : current.onboardedAt,
  };
  window.localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
