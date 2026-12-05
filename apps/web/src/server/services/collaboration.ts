import "server-only";
import crypto from "node:crypto";
import { db } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import type { DrawingCommentDTO, DrawingMemberDTO } from "@sketchdoc/core/contracts";
import type { CollaboratorRole, DocumentVisibility } from "@sketchdoc/db/enums";
import type { ShareRole, ShareSettingsWithRoleDTO } from "@/server/contracts-local";
import { requireDrawingAccess } from "./access";

function generateShareToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

export async function getShareSettings(userId: string, drawingId: string): Promise<ShareSettingsWithRoleDTO> {
  const drawing = await db.drawing.findFirst({
    where: { id: drawingId, ownerId: userId },
    select: {
      id: true,
      visibility: true,
      shareToken: true,
      shareRole: true,
      members: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!drawing) throw notFound("Drawing");

  return {
    drawingId: drawing.id,
    visibility: drawing.visibility,
    shareToken: drawing.shareToken,
    shareRole: drawing.shareRole === "OWNER" ? "EDITOR" : drawing.shareRole,
    members: drawing.members.map((m) => ({
      id: m.id,
      email: m.email,
      // DrawingMemberDTO (core) predates COMMENTER.
      role: m.role as DrawingMemberDTO["role"],
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

/**
 * Owner only. Rotating the token or making the board private revokes every
 * share grant (they are deleted; they would be invalid anyway). Changing the
 * link role applies to existing grants too.
 */
export async function updateShareSettings(
  userId: string,
  drawingId: string,
  input: { visibility: DocumentVisibility; rotateToken?: boolean; shareRole?: ShareRole },
): Promise<ShareSettingsWithRoleDTO> {
  const existing = await db.drawing.findFirst({
    where: { id: drawingId, ownerId: userId },
    select: { id: true, shareToken: true },
  });
  if (!existing) throw notFound("Drawing");

  const nextToken =
    input.visibility === "SHARED"
      ? input.rotateToken || !existing.shareToken
        ? generateShareToken()
        : existing.shareToken
      : null;

  await db.$transaction(async (tx) => {
    await tx.drawing.update({
      where: { id: drawingId },
      data: { visibility: input.visibility, shareToken: nextToken, ...(input.shareRole ? { shareRole: input.shareRole } : {}) },
    });
    if (nextToken !== existing.shareToken) {
      await tx.shareGrant.deleteMany({ where: { drawingId } });
    } else if (input.shareRole) {
      await tx.shareGrant.updateMany({ where: { drawingId }, data: { role: input.shareRole } });
    }
  });

  return getShareSettings(userId, drawingId);
}

export async function upsertDrawingMember(
  userId: string,
  drawingId: string,
  input: { email: string; role: CollaboratorRole },
): Promise<ShareSettingsWithRoleDTO> {
  const drawing = await db.drawing.findFirst({
    where: { id: drawingId, ownerId: userId },
    select: { id: true },
  });
  if (!drawing) throw notFound("Drawing");

  const email = input.email.trim().toLowerCase();
  await db.drawingMember.upsert({
    where: { drawingId_email: { drawingId, email } },
    create: { drawingId, email, role: input.role },
    update: { role: input.role },
  });

  return getShareSettings(userId, drawingId);
}

export async function removeDrawingMember(
  userId: string,
  drawingId: string,
  memberId: string,
): Promise<ShareSettingsWithRoleDTO> {
  const drawing = await db.drawing.findFirst({
    where: { id: drawingId, ownerId: userId },
    select: { id: true },
  });
  if (!drawing) throw notFound("Drawing");

  await db.drawingMember.deleteMany({
    where: { id: memberId, drawingId },
  });

  return getShareSettings(userId, drawingId);
}

const toCommentDTO = (r: {
  id: string;
  drawingId: string;
  authorName: string;
  body: string;
  x: number;
  y: number;
  reaction: string | null;
  resolved: boolean;
  createdAt: Date;
}): DrawingCommentDTO => ({
  id: r.id,
  drawingId: r.drawingId,
  authorName: r.authorName,
  body: r.body,
  x: r.x,
  y: r.y,
  reaction: r.reaction,
  resolved: r.resolved,
  createdAt: r.createdAt.toISOString(),
});

export async function listComments(userId: string, drawingId: string): Promise<DrawingCommentDTO[]> {
  await requireDrawingAccess(userId, drawingId, "VIEWER");
  const rows = await db.drawingComment.findMany({
    where: { drawingId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map(toCommentDTO);
}

export async function createComment(
  userId: string,
  drawingId: string,
  input: { authorName: string; body: string; x: number; y: number; reaction?: string },
): Promise<DrawingCommentDTO> {
  const role = await requireDrawingAccess(userId, drawingId, "VIEWER");
  if (role === "VIEWER") throw forbidden("Viewers cannot post comments");
  const r = await db.drawingComment.create({
    data: {
      drawingId,
      authorName: input.authorName,
      body: input.body,
      x: input.x,
      y: input.y,
      reaction: input.reaction ?? null,
    },
  });
  return toCommentDTO(r);
}
