/**
 * The device user's profile and the board mode. One source for these enums
 * (ADR-013): C's Prisma enums, B's labels and onboarding, and A's agent
 * context block all use exactly these values.
 */
import { z } from "zod";

/** "What do you mostly use SketchDoc for?" (onboarding, §3). */
export const USE_CASES = [
  "study",
  "teaching",
  "research",
  "team",
  "tech",
  "business",
  "design",
  "personal",
  "other",
] as const;
export const useCaseSchema = z.enum(USE_CASES);
export type UseCase = z.infer<typeof useCaseSchema>;

/** A board's mode (§5 Board.mode). It changes defaults, templates, AI behaviour and a few labels. */
export const BOARD_MODES = ["study", "teaching", "research", "team", "tech", "business", "design", "personal"] as const;
export const boardModeSchema = z.enum(BOARD_MODES);
export type BoardMode = z.infer<typeof boardModeSchema>;

/** The mode a new board gets from the user's use case. */
export const USE_CASE_TO_MODE: Readonly<Record<UseCase, BoardMode>> = {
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

export function modeForUseCase(useCase: UseCase | null | undefined): BoardMode {
  return useCase ? USE_CASE_TO_MODE[useCase] : "personal";
}

export const LEVELS = ["school", "college", "professional"] as const;
export const levelSchema = z.enum(LEVELS);
/** Alias kept for readers who look for "user level". */
export const userLevelSchema = levelSchema;
export type UserLevel = z.infer<typeof levelSchema>;

/**
 * UI languages. `hi-Latn` is Hinglish (Hindi written in Latin script).
 * The AI may answer in any language; see `languageTagSchema` in ./context.
 */
export const LANGUAGES = ["en", "hi", "hi-Latn"] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

export const DISPLAY_NAME_MAX = 60;
export const FIELD_MAX = 60;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v.length > 0 ? v : null))
    .nullable();

/** Profile of the device user (ADR-019: no sign-in; the profile belongs to the device user). */
export const userProfileSchema = z.object({
  displayName: optionalText(DISPLAY_NAME_MAX),
  useCase: useCaseSchema.nullable(),
  /** Free text with suggestions: "Biology", "Commerce", "Law", … */
  field: optionalText(FIELD_MAX),
  level: levelSchema.nullable(),
  language: languageSchema,
  /** Low-end phones: no heavy shadows or animations, lazy images. */
  liteMode: z.boolean(),
  /** Show tech words (Spec, tickets, node) outside Tech mode (ADR-018). */
  technicalWords: z.boolean(),
  /** ISO time onboarding finished or was skipped; null = show onboarding. */
  onboardedAt: z.iso.datetime().nullable(),
});
export type UserProfile = z.infer<typeof userProfileSchema>;
export type UserProfileDTO = UserProfile;

export const DEFAULT_USER_PROFILE: UserProfile = {
  displayName: null,
  useCase: null,
  field: null,
  level: null,
  language: "en",
  liteMode: false,
  technicalWords: false,
  onboardedAt: null,
};

/** PATCH /api/me/profile. `onboarded: true` sets `onboardedAt` to now (server time). */
export const updateUserProfileSchema = userProfileSchema
  .omit({ onboardedAt: true })
  .partial()
  .extend({ onboarded: z.literal(true).optional() })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;
/** Alias: the name Agent C asked for. */
export const updateProfileSchema = updateUserProfileSchema;

/** GET /api/me. No accounts (ADR-019): the user is the device user. */
export interface MeDTO {
  /** The device user's id. Safe to expose (the cookie is signed); B may namespace IndexedDB with it. */
  id: string;
  profile: UserProfileDTO;
}
