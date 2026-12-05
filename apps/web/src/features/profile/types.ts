/** Profile types come from `@sketchdoc/core/profile` (ADR-013); this file only re-exports them. */
export {
  USE_CASES,
  LEVELS as USER_LEVELS,
  LANGUAGES,
  USE_CASE_TO_MODE,
  DEFAULT_USER_PROFILE as EMPTY_PROFILE,
  type UseCase,
  type UserLevel,
  type Language,
  type UserProfileDTO,
  type MeDTO,
  type UpdateUserProfileInput as UpdateProfileInput,
} from "@sketchdoc/core/profile";
