import "server-only";
import crypto from "node:crypto";
import { db } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import type { DrawingCommentDTO, ShareSettingsDTO } from "@outpost/core/contracts";
import type { CollaboratorRole, DocumentVisibility } from "@outpost/db/enums";

function generateShareToken(): string {
  return crypto.randomBytes(18).toString("base64url");
}

/**
 * Server-enforced permission check for a drawing.
 * Never trusts client-side role claims.
 */
export async function resolveDrawingAccess(
  drawingId: string,
  userId: string,
  options?: { shareToken?: string | null; memberEmail?: string | null },
): Promise<CollaboratorRole> {
  const drawing = await db.drawing.findUnique({
    where: { id: drawingId },
    select: { ownerId: true, visibility: true, shareToken: true },
  });
  if (!drawing) throw notFound("Drawing");

  if (drawing.ownerId === userId) return "OWNER";
  if (drawing.visibility === "PRIVATE") {
    throw forbidden("This drawing is private");
  }

  if (options?.memberEmail) {
    const member = await db.drawingMember.findUnique({
      where: { drawingId_email: { drawingId, email: options.memberEmail.toLowerCase() } },
      select: { role: true },
    });
    if (member) return member.role;
  }

  if (options?.shareToken && drawing.shareToken && options.shareToken === drawing.shareToken) {
    return "EDITOR";
  }

  throw forbidden("Valid invite link or membership required to access this shared room");
}

export async function getShareSettings(userId: string, drawingId: string): Promise<ShareSettingsDTO> {
  const drawing = await db.drawing.findFirst({
    where: { id: drawingId, ownerId: userId },
    select: {
      id: true,
      visibility: true,
      shareToken: true,
      members: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!drawing) throw notFound("Drawing");

  return {
    drawingId: drawing.id,
    visibility: drawing.visibility,
    shareToken: drawing.shareToken,
    members: drawing.members.map((m) => ({
      id: m.id,
      email: m.email,
      role: m.role,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export async function updateShareSettings(
  userId: string,
  drawingId: string,
  input: { visibility: DocumentVisibility; rotateToken?: boolean },
): Promise<ShareSettingsDTO> {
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

  await db.drawing.update({
    where: { id: drawingId },
    data: { visibility: input.visibility, shareToken: nextToken },
  });

  return getShareSettings(userId, drawingId);
}

export async function upsertDrawingMember(
  userId: string,
  drawingId: string,
  input: { email: string; role: CollaboratorRole },
): Promise<ShareSettingsDTO> {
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
): Promise<ShareSettingsDTO> {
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

export async function listComments(userId: string, drawingId: string): Promise<DrawingCommentDTO[]> {
  await resolveDrawingAccess(drawingId, userId);
  const rows = await db.drawingComment.findMany({
    where: { drawingId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    drawingId: r.drawingId,
    authorName: r.authorName,
    body: r.body,
    x: r.x,
    y: r.y,
    reaction: r.reaction,
    resolved: r.resolved,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function createComment(
  userId: string,
  drawingId: string,
  input: { authorName: string; body: string; x: number; y: number; reaction?: string },
): Promise<DrawingCommentDTO> {
  const role = await resolveDrawingAccess(drawingId, userId);
  if (role === "VIEWER") {
    throw forbidden("Viewers cannot post comments");
  }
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
  return {
    id: r.id,
    drawingId: r.drawingId,
    authorName: r.authorName,
    body: r.body,
    x: r.x,
    y: r.y,
    reaction: r.reaction,
    resolved: r.resolved,
    createdAt: r.createdAt.toISOString(),
  };
}
