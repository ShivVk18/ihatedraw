/**
 * Local copies of Agent A's Wave 1 contracts (ADR-013), with the same names and
 * shapes as `ead2add` on agent/ai (`@outpost/core/profile`, `@outpost/core/contracts`).
 * The merge order is C → A → B, so this branch can't import them yet.
 *
 * TODO(agent-c, after A merges): delete this file and import from
 * `@outpost/core/profile` / `@outpost/core/contracts`. The extra C-only schemas
 * at the bottom (join, share role, role/sharedWithMe on DTOs) are requested from A.
 */
import { z } from "zod";
import {
  MAX_COVER_BYTES,
  MAX_FILE_BYTES,
  MAX_THUMBNAIL_BYTES,
  ALLOWED_COVER_MIME_TYPES,
  ALLOWED_FILE_MIME_TYPES,
  createDrawingSchema as coreCreateDrawingSchema,
  updateDrawingSchema as coreUpdateDrawingSchema,
  fileIdSchema,
  type DrawingDTO,
  type DrawingMetaDTO,
  type FolderDTO,
  type ShareSettingsDTO,
  type WorkspaceSnapshotDTO,
} from "@outpost/core/contracts";

/* ---- @outpost/core/profile (A) ------------------------------------------ */

export const USE_CASES = ["study", "teaching", "research", "team", "tech", "business", "design", "personal", "other"] as const;
export const useCaseSchema = z.enum(USE_CASES);
export type UseCase = z.infer<typeof useCaseSchema>;

export const BOARD_MODES = ["study", "teaching", "research", "team", "tech", "business", "design", "personal"] as const;
export const boardModeSchema = z.enum(BOARD_MODES);
export type BoardMode = z.infer<typeof boardModeSchema>;

export const USE_CASE_TO_MODE: Readonly<Record<UseCase, BoardMode>> = {
  study: "study",
  teaching: "teaching",
  research: "research",
  team: "team",
  tech: "tech",
  business: "business",
  design: "design",
  personal: "personal",
  other: "personal",
};

export function modeForUseCase(useCase: UseCase | null | undefined): BoardMode {
  return useCase ? USE_CASE_TO_MODE[useCase] : "personal";
}

export const LEVELS = ["school", "college", "professional"] as const;
export const levelSchema = z.enum(LEVELS);
export type UserLevel = z.infer<typeof levelSchema>;

export const LANGUAGES = ["en", "hi", "hi-Latn"] as const;
export const languageSchema = z.enum(LANGUAGES);
export type Language = z.infer<typeof languageSchema>;

export const DISPLAY_NAME_MAX = 60;
export const FIELD_MAX = 60;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v.length > 0 ? v : null))
    .nullable();

export const userProfileSchema = z.object({
  displayName: optionalText(DISPLAY_NAME_MAX),
  useCase: useCaseSchema.nullable(),
  field: optionalText(FIELD_MAX),
  level: levelSchema.nullable(),
  language: languageSchema,
  liteMode: z.boolean(),
  technicalWords: z.boolean(),
  onboardedAt: z.iso.datetime().nullable(),
});
export type UserProfile = z.infer<typeof userProfileSchema>;
export type UserProfileDTO = UserProfile;

export const DEFAULT_USER_PROFILE: UserProfile = {
  displayName: null,
  useCase: null,
  field: null,
  level: null,
  language: "en",
  liteMode: false,
  technicalWords: false,
  onboardedAt: null,
};

export const updateUserProfileSchema = userProfileSchema
  .omit({ onboardedAt: true })
  .partial()
  .extend({ onboarded: z.literal(true).optional() })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;

export interface MeDTO {
  user: { id: string; displayName: string | null };
  profile: UserProfileDTO;
}

/* ---- @outpost/core/contracts additions (A) ------------------------------- */

export const BOARD_ROLES = ["OWNER", "EDITOR", "COMMENTER", "VIEWER"] as const;
export const boardRoleSchema = z.enum(BOARD_ROLES);
export type BoardRole = z.infer<typeof boardRoleSchema>;

const boardContextShape = {
  mode: boardModeSchema,
  field: z.string().trim().max(FIELD_MAX).nullable(),
  language: languageSchema,
};

export const updateBoardContextSchema = z
  .object(boardContextShape)
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

const id = z.string().min(1).max(64);

export const UPLOAD_PURPOSES = ["board-file", "thumbnail", "cover"] as const;
export const uploadPurposeSchema = z.enum(UPLOAD_PURPOSES);
export type UploadPurpose = z.infer<typeof uploadPurposeSchema>;

export const UPLOAD_LIMITS: Record<UploadPurpose, { maxBytes: number; mime: readonly string[] }> = {
  "board-file": { maxBytes: MAX_FILE_BYTES, mime: ALLOWED_FILE_MIME_TYPES },
  thumbnail: { maxBytes: MAX_THUMBNAIL_BYTES, mime: ["image/png", "image/jpeg", "image/webp"] },
  cover: { maxBytes: MAX_COVER_BYTES, mime: ALLOWED_COVER_MIME_TYPES },
};

export const createUploadSchema = z
  .object({
    purpose: uploadPurposeSchema,
    boardId: id.optional(),
    folderId: id.optional(),
    fileId: fileIdSchema.optional(),
    mime: z.string().trim().min(1).max(100),
    bytes: z.number().int().positive(),
  })
  .superRefine((v, ctx) => {
    const limit = UPLOAD_LIMITS[v.purpose];
    if (v.bytes > limit.maxBytes) {
      ctx.addIssue({ code: "custom", path: ["bytes"], message: `File is larger than ${limit.maxBytes} bytes` });
    }
    if (!limit.mime.includes(v.mime)) {
      ctx.addIssue({ code: "custom", path: ["mime"], message: `Unsupported file type ${v.mime}` });
    }
    if (v.purpose === "board-file" && (!v.boardId || !v.fileId)) {
      ctx.addIssue({ code: "custom", path: ["boardId"], message: "board-file needs boardId and fileId" });
    }
    if (v.purpose === "thumbnail" && !v.boardId) {
      ctx.addIssue({ code: "custom", path: ["boardId"], message: "thumbnail needs boardId" });
    }
    if (v.purpose === "cover" && !v.folderId) {
      ctx.addIssue({ code: "custom", path: ["folderId"], message: "cover needs folderId" });
    }
  });
export type CreateUploadInput = z.infer<typeof createUploadSchema>;

export interface UploadTicketDTO {
  assetId: string;
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}

export interface UploadCompleteDTO {
  assetId: string;
  url: string;
  drawing?: DrawingMetaDTO;
  folder?: FolderDTO;
}

export const realtimeTokenRequestSchema = z.object({
  boardId: id,
  shareToken: z.string().trim().min(1).max(200).optional(),
});
export type RealtimeTokenRequest = z.infer<typeof realtimeTokenRequestSchema>;

export interface RealtimeTokenDTO {
  token: string;
  url: string;
  documentName: string;
  role: BoardRole;
  expiresAt: string;
}

/* ---- Requested from A by C (not on agent/ai yet) ------------------------- */

/** POST /api/drawings/:id/join */
export const joinBoardSchema = z.object({ shareToken: z.string().trim().min(1).max(200) });

/** Link role for share links (EDITOR by default). OWNER is never a link role. */
export const SHARE_ROLES = ["EDITOR", "COMMENTER", "VIEWER"] as const;
export const shareRoleSchema = z.enum(SHARE_ROLES);
export type ShareRole = z.infer<typeof shareRoleSchema>;

export const updateShareSchema = z.object({
  visibility: z.enum(["PRIVATE", "SHARED"]),
  rotateToken: z.boolean().optional(),
  shareRole: shareRoleSchema.optional(),
});

/** Board mode/field/language on create and update. */
export const createBoardSchema = coreCreateDrawingSchema.extend({
  mode: boardModeSchema.optional(),
  field: boardContextShape.field.optional(),
  language: languageSchema.optional(),
});

export const updateBoardSchema = z
  .object({
    ...coreUpdateDrawingSchema.shape,
    mode: boardModeSchema.optional(),
    field: boardContextShape.field.optional(),
    language: languageSchema.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update");

export type BoardContext = { mode: BoardMode; field: string | null; language: Language };
export type BoardMetaDTO = DrawingMetaDTO & BoardContext;
export type BoardDTO = DrawingDTO & BoardContext & { role: BoardRole };
export type SharedBoardDTO = BoardMetaDTO & { role: BoardRole };
export type ShareSettingsWithRoleDTO = ShareSettingsDTO & { shareRole: ShareRole };
export type WorkspaceSnapshotWithSharedDTO = WorkspaceSnapshotDTO & { sharedWithMe: SharedBoardDTO[] };
