import "server-only";
import { resolveBoardRole, roleAtLeast } from "@sketchdoc/db/repos";
import { db } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import type { BoardRole } from "@/server/contracts-local";

/**
 * Board access for the device user: the creating device is OWNER; a device
 * that joined through the share link has its grant's role while the link is
 * valid. Boards the device can't see at all are a 404 (no existence leak).
 */
export async function requireDrawingAccess(userId: string, drawingId: string, min: BoardRole): Promise<BoardRole> {
  const role = await resolveBoardRole(db, userId, drawingId);
  if (!role) throw notFound("Drawing");
  if (!roleAtLeast(role, min)) {
    throw forbidden(
      min === "OWNER" ? "Only the board's owner can do this" : `This needs ${min.toLowerCase()} access to the board`,
    );
  }
  return role;
}
