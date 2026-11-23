import "server-only";
import { db } from "@/server/db";
import type { SettingsDTO } from "@/lib/contracts";

/**
 * Personal, single-user app: every request acts as the local user. This is the
 * one place to swap in real authentication later.
 */
export const LOCAL_USER_ID = "local-user";

let ensured: Promise<string> | null = null;

export function getCurrentUserId(): Promise<string> {
  ensured ??= db.user
    .upsert({
      where: { id: LOCAL_USER_ID },
      create: { id: LOCAL_USER_ID, name: "Me" },
      update: {},
    })
    .then((u) => u.id)
    .catch((err: unknown) => {
      ensured = null; // retry on next request
      throw err;
    });
  return ensured;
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
