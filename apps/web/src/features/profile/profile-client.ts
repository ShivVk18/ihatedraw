/**
 * The one file that talks to the profile API. Swap the mock imports for real
 * calls when C's `/api/me` lands (ADR-019: device user, no sign-in):
 *   getMe → GET /api/me; updateProfile → PATCH /api/me/profile.
 */
import { getMeMock, updateProfileMock } from "./profile-client.mock";
import type { MeDTO, UpdateProfileInput, UserProfileDTO } from "./types";

export const getMe = (): Promise<MeDTO> => getMeMock();
export const updateProfile = (input: UpdateProfileInput): Promise<UserProfileDTO> => updateProfileMock(input);
