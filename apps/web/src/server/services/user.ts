import "server-only";
import { db } from "@/server/db";
import type { SettingsDTO } from "@outpost/core/contracts";
import {
  DEFAULT_USER_PROFILE,
  languageSchema,
  levelSchema,
  useCaseSchema,
  type MeDTO,
  type UpdateUserProfileInput,
  type UserProfileDTO,
} from "@/server/contracts-local";

/**
 * Per-browser / per-device user isolation (ADR-019): each device has its own
 * user, identified by the signed `outpost_uid` cookie (see lib/auth/device.ts).
 */
const ensuredUsers = new Map<string, Promise<string>>();

export function ensureUser(userId: string): Promise<string> {
  const existing = ensuredUsers.get(userId);
  if (existing) return existing;

  const pending = db.user
    .upsert({
      where: { id: userId },
      create: { id: userId, name: "Me" },
      update: {},
    })
    .then((u) => u.id)
    .catch((err: unknown) => {
      ensuredUsers.delete(userId);
      throw err;
    });

  if (ensuredUsers.size > 500) {
    ensuredUsers.clear();
  }
  ensuredUsers.set(userId, pending);
  return pending;
}

export async function getSettings(userId: string): Promise<SettingsDTO> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { workspaceName: true } });
  return { workspaceName: user.workspaceName };
}

export async function updateSettings(userId: string, input: { workspaceName: string }): Promise<SettingsDTO> {
  const user = await db.user.update({
    where: { id: userId },
    data: { workspaceName: input.workspaceName },
    select: { workspaceName: true },
  });
  return { workspaceName: user.workspaceName };
}

const profileSelect = {
  displayName: true,
  useCase: true,
  field: true,
  level: true,
  language: true,
  liteMode: true,
  technicalWords: true,
  onboardedAt: true,
} as const;

type ProfileRow = {
  displayName: string | null;
  useCase: string | null;
  field: string | null;
  level: string | null;
  language: string;
  liteMode: boolean;
  technicalWords: boolean;
  onboardedAt: Date | null;
};

/** Stored as text (ADR-013 values); anything unknown reads back as "not set". */
function toProfileDTO(row: ProfileRow): UserProfileDTO {
  const useCase = useCaseSchema.safeParse(row.useCase);
  const level = levelSchema.safeParse(row.level);
  const language = languageSchema.safeParse(row.language);
  return {
    displayName: row.displayName,
    useCase: useCase.success ? useCase.data : null,
    field: row.field,
    level: level.success ? level.data : null,
    language: language.success ? language.data : DEFAULT_USER_PROFILE.language,
    liteMode: row.liteMode,
    technicalWords: row.technicalWords,
    onboardedAt: row.onboardedAt?.toISOString() ?? null,
  };
}

export async function getMe(userId: string): Promise<MeDTO> {
  const row = await db.user.findUniqueOrThrow({ where: { id: userId }, select: profileSelect });
  const profile = toProfileDTO(row);
  return { user: { id: userId, displayName: profile.displayName }, profile };
}

export async function updateProfile(userId: string, input: UpdateUserProfileInput): Promise<UserProfileDTO> {
  const { onboarded, ...fields } = input;
  const row = await db.user.update({
    where: { id: userId },
    data: { ...fields, ...(onboarded ? { onboardedAt: new Date() } : {}) },
    select: profileSelect,
  });
  return toProfileDTO(row);
}
