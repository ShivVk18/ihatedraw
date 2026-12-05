import "server-only";
import { isGrantValid } from "@sketchdoc/db/repos";
import { db } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import type { BoardMetaDTO, BoardRole, SharedBoardDTO } from "@/server/contracts-local";
import { drawingMetaSelect, toDrawingMetaDTO } from "./mappers";

/**
 * Opening an invite link: records (or refreshes) this device's ShareGrant with
 * the board's current link role. The owner's own device needs no grant.
 */
export async function joinBoard(
  userId: string,
  drawingId: string,
  shareToken: string,
): Promise<BoardMetaDTO & { role: BoardRole }> {
  const board = await db.drawing.findUnique({
    where: { id: drawingId },
    select: { ...drawingMetaSelect, shareToken: true, shareRole: true },
  });
  if (!board) throw notFound("Drawing");
  if (board.ownerId === userId) return { ...toDrawingMetaDTO(board), role: "OWNER" };
  if (board.deletedAt || !isGrantValid(board, { shareToken })) {
    throw forbidden("This invite link is no longer valid");
  }
  const role = board.shareRole === "OWNER" ? "EDITOR" : board.shareRole;
  await db.shareGrant.upsert({
    where: { drawingId_userId: { drawingId, userId } },
    create: { drawingId, userId, role, shareToken, lastOpenedAt: new Date() },
    update: { role, shareToken, lastOpenedAt: new Date() },
  });
  return { ...toDrawingMetaDTO(board), folderId: null, isFavorite: false, role };
}

/** Boards other devices shared with this one (valid grants only), most recently opened first. */
export async function listSharedWithMe(userId: string): Promise<SharedBoardDTO[]> {
  const grants = await db.shareGrant.findMany({
    where: { userId, drawing: { deletedAt: null, visibility: "SHARED", ownerId: { not: userId } } },
    include: { drawing: { select: { ...drawingMetaSelect, shareToken: true } } },
    orderBy: [{ lastOpenedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    take: 100,
  });
  return grants
    .filter((g) => isGrantValid(g.drawing, g))
    .map((g) => ({
      ...toDrawingMetaDTO(g.drawing),
      folderId: null,
      isFavorite: false,
      lastOpenedAt: g.lastOpenedAt?.toISOString() ?? null,
      role: g.role,
    }));
}
