import "server-only";
import { db } from "@/server/db";
import type { SettingsDTO } from "@outpost/core/contracts";

/**
 * Per-browser / per-device user isolation: each device receives a unique
 * `sketchai_uid` cookie so workspaces, folders, and drawings are never shared
 * across different users or devices.
 */
export const LOCAL_USER_ID = "local-user";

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

export function getCurrentUserId(userId = LOCAL_USER_ID): Promise<string> {
  return ensureUser(userId);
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
