/**
 * Tests for @sketchdoc/core profile, context and contract schemas. They live in
 * the ai package because core has no test runner of its own yet.
 */
import { describe, expect, it } from "vitest";
import {
  BOARD_MODES,
  DEFAULT_USER_PROFILE,
  USE_CASES,
  USE_CASE_TO_MODE,
  modeForUseCase,
  updateUserProfileSchema,
  userProfileSchema,
} from "@sketchdoc/core/profile";
import { DEFAULT_AGENT_CONTEXT, agentContextSchema, buildAgentContext } from "@sketchdoc/core/context";
import {
  boardRoleSchema,
  createUploadSchema,
  joinBoardSchema,
  realtimeTokenRequestSchema,
  updateDrawingSchema,
  updateShareSchema,
  upsertBoardMemberSchema,
} from "@sketchdoc/core/contracts";
import { agentRunIdOf, createDefaultAppState, isAgentElement } from "@sketchdoc/core/canvas-types";
import { CANVAS_TONES, DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";

describe("profile", () => {
  it("maps every use case to a board mode", () => {
    for (const u of USE_CASES) expect(BOARD_MODES).toContain(USE_CASE_TO_MODE[u]);
    expect(modeForUseCase("other")).toBe("personal");
    expect(modeForUseCase(null)).toBe("personal");
  });

  it("accepts the default profile and normalises empty text to null", () => {
    expect(userProfileSchema.parse(DEFAULT_USER_PROFILE)).toEqual(DEFAULT_USER_PROFILE);
    const p = userProfileSchema.parse({ ...DEFAULT_USER_PROFILE, field: "  ", displayName: " Asha " });
    expect(p.field).toBeNull();
    expect(p.displayName).toBe("Asha");
  });

  it("validates profile updates", () => {
    expect(updateUserProfileSchema.safeParse({}).success).toBe(false);
    expect(updateUserProfileSchema.safeParse({ level: "school", onboarded: true }).success).toBe(true);
    expect(updateUserProfileSchema.safeParse({ language: "fr" }).success).toBe(false);
    expect(updateUserProfileSchema.safeParse({ useCase: "astronaut" }).success).toBe(false);
  });
});

describe("agent context", () => {
  it("defaults the language and accepts BCP 47 tags", () => {
    expect(agentContextSchema.parse({ mode: "study", level: "school" }).language).toBe("en");
    expect(agentContextSchema.safeParse({ mode: "study", level: "school", language: "hi-Latn" }).success).toBe(true);
    expect(agentContextSchema.safeParse({ mode: "study", level: "school", language: "not a tag" }).success).toBe(false);
  });

  it("builds from board and profile, board first", () => {
    const ctx = buildAgentContext({
      board: { mode: "study", field: "Biology", language: "hi" },
      profile: { field: "Commerce", level: "school", language: "en" },
    });
    expect(ctx).toEqual({ mode: "study", field: "Biology", level: "school", language: "hi" });
    expect(buildAgentContext({})).toEqual(DEFAULT_AGENT_CONTEXT);
  });
});

describe("contracts", () => {
  it("has COMMENTER", () => {
    expect(boardRoleSchema.options).toEqual(["OWNER", "EDITOR", "COMMENTER", "VIEWER"]);
    expect(upsertBoardMemberSchema.safeParse({ email: "a@b.co", role: "COMMENTER" }).success).toBe(true);
  });

  it("checks upload purpose, size and type", () => {
    const ok = createUploadSchema.safeParse({
      purpose: "board-file",
      drawingId: "b1",
      fileId: "f".repeat(40),
      mime: "image/png",
      bytes: 1000,
    });
    expect(ok.success).toBe(true);
    expect(createUploadSchema.safeParse({ purpose: "cover", mime: "image/png", bytes: 10 }).success).toBe(false);
    expect(
      createUploadSchema.safeParse({ purpose: "thumbnail", drawingId: "b1", mime: "image/png", bytes: 50 * 1024 * 1024 })
        .success,
    ).toBe(false);
    expect(
      createUploadSchema.safeParse({ purpose: "cover", folderId: "x", mime: "application/zip", bytes: 10 }).success,
    ).toBe(false);
  });

  it("validates join and share-role inputs", () => {
    expect(joinBoardSchema.safeParse({ shareToken: "abc" }).success).toBe(true);
    expect(joinBoardSchema.safeParse({ shareToken: "" }).success).toBe(false);
    expect(updateShareSchema.safeParse({ visibility: "SHARED", shareRole: "COMMENTER" }).success).toBe(true);
    expect(updateShareSchema.safeParse({ visibility: "SHARED", shareRole: "OWNER" }).success).toBe(false);
    expect(updateDrawingSchema.safeParse({ mode: "study" }).success).toBe(true);
    expect(updateDrawingSchema.safeParse({}).success).toBe(false);
  });

  it("validates realtime token requests", () => {
    expect(realtimeTokenRequestSchema.safeParse({ drawingId: "b1" }).success).toBe(true);
    expect(realtimeTokenRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe("canvas types and theme", () => {
  it("reads agent element metadata", () => {
    expect(isAgentElement({ customData: { createdBy: "agent", agentRunId: "run1" } })).toBe(true);
    expect(isAgentElement({ customData: undefined })).toBe(false);
    expect(agentRunIdOf({ customData: { agentRunId: "run1" } })).toBe("run1");
  });

  it("uses the §4 canvas defaults", () => {
    const s = createDefaultAppState();
    expect(s.viewBackgroundColor).toBe("#F8F8FA");
    expect(s.currentItemStrokeColor).toBe("#16181D");
    expect(s.currentItemRoughness).toBe(0);
  });

  it("has a colour for every tone", () => {
    for (const t of CANVAS_TONES) expect(DEFAULT_CANVAS_THEME.tone[t].fill).toMatch(/^#[0-9A-F]{6}$/i);
  });
});
