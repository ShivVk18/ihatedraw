import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";

type Tx = Prisma.TransactionClient;

/**
 * Trash model: only the item the user trashed gets `deletedAt`. Everything
 * beneath a trashed folder stays untouched but is hidden with it, so a restore
 * brings the whole subtree back exactly as it was.
 */

/** Ids of folders that are trashed or live under a trashed folder. */
export async function hiddenFolderIds(ownerId: string, tx: Tx = db): Promise<Set<string>> {
  const rows = await tx.folder.findMany({
    where: { ownerId },
    select: { id: true, parentId: true, deletedAt: true },
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const memo = new Map<string, boolean>();
  const isHidden = (id: string): boolean => {
    const cached = memo.get(id);
    if (cached !== undefined) return cached;
    memo.set(id, false); // cycle guard (cycles are prevented elsewhere)
    const row = byId.get(id);
    const hidden = !row ? true : row.deletedAt !== null || (row.parentId !== null && isHidden(row.parentId));
    memo.set(id, hidden);
    return hidden;
  };
  return new Set(rows.filter((r) => isHidden(r.id)).map((r) => r.id));
}

/** Whether `folderId` and all of its ancestors are out of the trash. */
export async function isFolderLive(ownerId: string, folderId: string, tx: Tx = db): Promise<boolean | null> {
  const rows = await tx.$queryRaw<{ total: bigint; trashed: bigint }[]>`
    WITH RECURSIVE anc AS (
      SELECT id, "parentId", "deletedAt" FROM "Folder" WHERE id = ${folderId} AND "ownerId" = ${ownerId}
      UNION ALL
      SELECT f.id, f."parentId", f."deletedAt" FROM "Folder" f JOIN anc ON f.id = anc."parentId"
    )
    SELECT count(*) AS total, count("deletedAt") AS trashed FROM anc`;
  const row = rows[0];
  if (!row || row.total === BigInt(0)) return null;
  return row.trashed === BigInt(0);
}

/** Throws 404 unless the folder exists and is not (inside) the trash. */
export async function requireLiveFolder(ownerId: string, folderId: string, tx: Tx = db): Promise<void> {
  if ((await isFolderLive(ownerId, folderId, tx)) !== true) throw notFound("Folder");
}
