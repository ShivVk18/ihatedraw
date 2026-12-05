/**
 * TODO(agent/ai merge): replace with the schemas from `@outpost/core` (ADR-013):
 * useCaseSchema, userLevelSchema, languageSchema, UserProfileDTO, MeDTO,
 * USE_CASE_TO_MODE. Values here mirror them exactly.
 */
import type { BoardMode } from "@outpost/ui/labels";

export const USE_CASES = ["study", "teaching", "research", "team", "tech", "business", "design", "personal", "other"] as const;
export type UseCase = (typeof USE_CASES)[number];

export const USER_LEVELS = ["school", "college", "professional"] as const;
export type UserLevel = (typeof USER_LEVELS)[number];

export const USE_CASE_TO_MODE: Record<UseCase, BoardMode> = {
  study: "study",
  teaching: "teaching",
  research: "research",
  team: "team",
  tech: "tech",
  business: "business",
  design: "design",
  personal: "personal",
  other: "personal",
};

export interface UserProfileDTO {
  displayName: string | null;
  useCase: UseCase | null;
  field: string | null;
  level: UserLevel | null;
  /** BCP 47, e.g. "en", "hi", "hi-Latn" (Hinglish). */
  language: string;
  liteMode: boolean;
  technicalWords: boolean;
  onboardedAt: string | null;
}

export interface MeDTO {
  id: string;
  profile: UserProfileDTO;
}

export type UpdateProfileInput = Partial<Omit<UserProfileDTO, "onboardedAt">> & { onboarded?: true };

export const EMPTY_PROFILE: UserProfileDTO = {
  displayName: null,
  useCase: null,
  field: null,
  level: null,
  language: "en",
  liteMode: false,
  technicalWords: false,
  onboardedAt: null,
};
