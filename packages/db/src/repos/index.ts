/**
 * DB access functions shared by apps/web, apps/realtime and (Wave 2) apps/worker.
 * Plain Node, no `server-only` (ADR-006). Callers pass a client or transaction.
 */
import type { PrismaClient, Prisma } from "../generated/prisma/client";
import type { CollaboratorRole } from "../generated/prisma/enums";

type Db = PrismaClient | Prisma.TransactionClient;

export type BoardRole = CollaboratorRole;

const RANK: Record<BoardRole, number> = { VIEWER: 0, COMMENTER: 1, EDITOR: 2, OWNER: 3 };

export function roleAtLeast(role: BoardRole, min: BoardRole): boolean {
  return RANK[role] >= RANK[min];
}

/** A grant counts only while the board is shared with the same token it was made with. */
export function isGrantValid(
  board: { visibility: "PRIVATE" | "SHARED"; shareToken: string | null },
  grant: { shareToken: string },
): boolean {
  return board.visibility === "SHARED" && board.shareToken !== null && board.shareToken === grant.shareToken;
}

/**
 * The device's role on a board: OWNER for the creating device, else the role of
 * a valid ShareGrant, else null. Trashed boards give null to everyone but the owner.
 */
export async function resolveBoardRole(db: Db, userId: string, drawingId: string): Promise<BoardRole | null> {
  const board = await db.drawing.findUnique({
    where: { id: drawingId },
    select: {
      ownerId: true,
      visibility: true,
      shareToken: true,
      deletedAt: true,
      grants: { where: { userId }, select: { role: true, shareToken: true } },
    },
  });
  if (!board) return null;
  if (board.ownerId === userId) return "OWNER";
  if (board.deletedAt) return null;
  const grant = board.grants[0];
  return grant && isGrantValid(board, grant) ? grant.role : null;
}

export interface UserProfileRow {
  displayName: string | null;
  useCase: string | null;
  field: string | null;
  level: string | null;
  language: string;
  liteMode: boolean;
  technicalWords: boolean;
  onboardedAt: Date | null;
}

/** The device user's onboarding profile (A's agent context block, §6). */
export async function getUserProfile(db: Db, userId: string): Promise<UserProfileRow | null> {
  return db.user.findUnique({
    where: { id: userId },
    select: {
      displayName: true,
      useCase: true,
      field: true,
      level: true,
      language: true,
      liteMode: true,
      technicalWords: true,
      onboardedAt: true,
    },
  });
}

/** What the agent needs to know about a board. */
export async function getBoardContext(db: Db, drawingId: string) {
  return db.drawing.findUnique({
    where: { id: drawingId },
    select: { id: true, title: true, ownerId: true, mode: true, field: true, language: true, sceneData: true },
  });
}
