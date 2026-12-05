import "server-only";
import type { ActivityType, Prisma } from "@sketchdoc/db/client";
import { db } from "@/server/db";
import type { ActivityDTO } from "@sketchdoc/core/contracts";
import { toActivityDTO } from "./mappers";

type Tx = Prisma.TransactionClient;

export async function logActivity(
  ownerId: string,
  type: ActivityType,
  target: { id: string; name: string },
  tx: Tx = db,
): Promise<void> {
  await tx.activity.create({
    data: { ownerId, type, targetId: target.id, targetName: target.name },
  });
}

/** Edits are logged at most once per drawing per window to keep the feed readable. */
const EDIT_LOG_WINDOW_MS = 10 * 60 * 1000;

export async function logDrawingEdited(
  ownerId: string,
  target: { id: string; name: string },
): Promise<void> {
  const recent = await db.activity.findFirst({
    where: {
      ownerId,
      targetId: target.id,
      type: "DRAWING_EDITED",
      createdAt: { gte: new Date(Date.now() - EDIT_LOG_WINDOW_MS) },
    },
    select: { id: true },
  });
  if (!recent) await logActivity(ownerId, "DRAWING_EDITED", target);
}

export async function listActivity(ownerId: string, limit = 30): Promise<ActivityDTO[]> {
  const rows = await db.activity.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: Math.min(Math.max(limit, 1), 100),
  });
  return rows.map(toActivityDTO);
}
