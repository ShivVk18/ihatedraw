import { beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/errors";
import { createDrawing } from "@/server/services/drawings";
import {
  createComment,
  getShareSettings,
  listComments,
  removeDrawingMember,
  resolveDrawingAccess,
  updateShareSettings,
  upsertDrawingMember,
} from "@/server/services/collaboration";
import { resetWorkspace } from "../support/db";

let me: string;
beforeEach(async () => {
  me = await resetWorkspace();
});

describe("collaboration & room permissions", () => {
  it("keeps drawings private by default and blocks non-owners", async () => {
    const d = await createDrawing(me, { title: "Private Note", folderId: null });
    const settings = await getShareSettings(me, d.id);
    expect(settings.visibility).toBe("PRIVATE");
    expect(settings.shareToken).toBeNull();

    await expect(resolveDrawingAccess(d.id, "other-user")).rejects.toThrow(AppError);
  });

  it("enables shared rooms with invite tokens and member roles", async () => {
    const d = await createDrawing(me, { title: "Team Diagram", folderId: null });
    const shared = await updateShareSettings(me, d.id, { visibility: "SHARED" });
    expect(shared.visibility).toBe("SHARED");
    expect(shared.shareToken).toBeTruthy();

    // Valid invite token grants EDITOR access; wrong token is rejected.
    const tokenRole = await resolveDrawingAccess(d.id, "guest-user", { shareToken: shared.shareToken });
    expect(tokenRole).toBe("EDITOR");
    await expect(resolveDrawingAccess(d.id, "guest-user", { shareToken: "wrong-token" })).rejects.toThrow(AppError);

    // Explicit member roles (VIEWER / EDITOR) are enforced.
    const withMembers = await upsertDrawingMember(me, d.id, { email: "viewer@example.com", role: "VIEWER" });
    expect(withMembers.members).toHaveLength(1);
    const memberRole = await resolveDrawingAccess(d.id, "guest-user", { memberEmail: "viewer@example.com" });
    expect(memberRole).toBe("VIEWER");

    const afterRemove = await removeDrawingMember(me, d.id, withMembers.members[0].id);
    expect(afterRemove.members).toHaveLength(0);
  });

  it("creates and lists comments on a drawing", async () => {
    const d = await createDrawing(me, { title: "Review", folderId: null });
    const c = await createComment(me, d.id, {
      authorName: "Alice",
      body: "Looks clean!",
      x: 120,
      y: 240,
      reaction: "👍",
    });
    expect(c.body).toBe("Looks clean!");
    const list = await listComments(me, d.id);
    expect(list).toHaveLength(1);
    expect(list[0].reaction).toBe("👍");
  });
});
