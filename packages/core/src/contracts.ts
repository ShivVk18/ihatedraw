/**
 * Shared API contracts: request validation schemas (used server-side) and the
 * DTO shapes returned by the API (used client-side). Kept framework-agnostic.
 */
import { z } from "zod";
import { boardModeSchema, languageSchema, type BoardMode, type Language } from "./profile";

export {
  USE_CASES,
  useCaseSchema,
  BOARD_MODES,
  boardModeSchema,
  USE_CASE_TO_MODE,
  modeForUseCase,
  LEVELS,
  levelSchema,
  userLevelSchema,
  LANGUAGES,
  languageSchema,
  userProfileSchema,
  updateUserProfileSchema,
  updateProfileSchema,
  DEFAULT_USER_PROFILE,
} from "./profile";
export type {
  UseCase,
  BoardMode,
  UserLevel,
  Language,
  UserProfile,
  UserProfileDTO,
  UpdateUserProfileInput,
  MeDTO,
} from "./profile";

/** Per-board roles. COMMENTER can comment but not edit (Wave 1). */
export const BOARD_ROLES = ["OWNER", "EDITOR", "COMMENTER", "VIEWER"] as const;
export const boardRoleSchema = z.enum(BOARD_ROLES);
export type BoardRole = z.infer<typeof boardRoleSchema>;

/** Roles a share link can grant (never OWNER). */
export const SHARE_ROLES = ["EDITOR", "COMMENTER", "VIEWER"] as const;
export const shareRoleSchema = z.enum(SHARE_ROLES);
export type ShareRole = z.infer<typeof shareRoleSchema>;

export const NAME_MAX = 120;

const name = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(NAME_MAX, `Name must be at most ${NAME_MAX} characters`)
  .refine((v) => !/[\u0000-\u001f]/.test(v), "Name contains invalid characters");

const id = z.string().min(1).max(64);

/* ----------------------------------------------------------------------------
 * Scene
 * ------------------------------------------------------------------------- */

/** Persisted canvas scene, minus binary files (stored separately). */
export const sceneDataSchema = z.object({
  elements: z.array(
    z.looseObject({ id: z.string(), type: z.string() }),
  ),
  appState: z.record(z.string(), z.unknown()),
});
export type SceneData = z.infer<typeof sceneDataSchema>;

export const EMPTY_SCENE: SceneData = { elements: [], appState: {} };

/* ----------------------------------------------------------------------------
 * Requests
 * ------------------------------------------------------------------------- */

/* ----------------------------------------------------------------------------
 * Folder appearance
 * ------------------------------------------------------------------------- */

/** Folder colour keys. The palette itself lives in CSS (`--folder-<key>`). */
export const FOLDER_COLORS = ["stone", "clay", "amber", "olive", "moss", "teal", "slate", "plum"] as const;
export type FolderColor = (typeof FOLDER_COLORS)[number];

/** Folder icon keys, mapped to icons in the workspace UI. */
export const FOLDER_ICONS = [
  "folder",
  "layers",
  "compass",
  "lightbulb",
  "rocket",
  "book",
  "box",
  "flask",
  "palette",
  "map",
  "briefcase",
  "target",
  "workflow",
  "database",
  "pen",
  "sparkle",
] as const;
export type FolderIcon = (typeof FOLDER_ICONS)[number];

export const DESCRIPTION_MAX = 280;

const description = z
  .string()
  .max(DESCRIPTION_MAX, `Description must be at most ${DESCRIPTION_MAX} characters`)
  .transform((v) => v.trim());

export const createFolderSchema = z.object({
  name,
  parentId: id.nullable().default(null),
  description: description.optional(),
  color: z.enum(FOLDER_COLORS).optional(),
  icon: z.enum(FOLDER_ICONS).optional(),
});

export const updateFolderSchema = z
  .object({
    name: name.optional(),
    /** `null` moves the folder to the workspace root. */
    parentId: id.nullable().optional(),
    description: description.optional(),
    color: z.enum(FOLDER_COLORS).optional(),
    icon: z.enum(FOLDER_ICONS).optional(),
    isPinned: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update");

export const updateSettingsSchema = z.object({ workspaceName: name });

export const ALLOWED_COVER_MIME_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export const MAX_COVER_BYTES = 5 * 1024 * 1024;

export const createDrawingSchema = z.object({
  title: name,
  folderId: id.nullable().default(null),
  sceneData: sceneDataSchema.optional(),
  /** Marks the drawing as imported (affects the activity log only). */
  imported: z.boolean().optional(),
  /** Board mode, field and language (§5). The server defaults them from the profile. */
  mode: boardModeSchema.optional(),
  field: z.string().trim().max(60).nullable().optional(),
  language: languageSchema.optional(),
});

export const updateDrawingSchema = z
  .object({
    title: name.optional(),
    folderId: id.nullable().optional(),
    isFavorite: z.boolean().optional(),
    mode: boardModeSchema.optional(),
    field: z.string().trim().max(60).nullable().optional(),
    language: languageSchema.optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update");

export const saveSceneSchema = z.object({
  /** The version the client's changes are based on. */
  baseVersion: z.number().int().positive(),
  sceneData: sceneDataSchema,
  /** Overwrite even if the server has a newer version (explicit user choice). */
  force: z.boolean().optional(),
});

export const ALLOWED_FILE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/svg+xml",
  "image/bmp",
  "image/x-icon",
  "image/avif",
] as const;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;

export const fileIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid file id");

/* ----------------------------------------------------------------------------
 * Responses
 * ------------------------------------------------------------------------- */

export interface FolderDTO {
  id: string;
  name: string;
  parentId: string | null;
  description: string;
  color: FolderColor;
  icon: FolderIcon;
  isPinned: boolean;
  /** Relative, cache-busted URL of the cover image; null if none. */
  coverUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DrawingMetaDTO {
  id: string;
  title: string;
  folderId: string | null;
  version: number;
  isFavorite: boolean;
  visibility?: "PRIVATE" | "SHARED";
  /** Relative URL of the thumbnail, cache-busted; null if none yet. */
  thumbnailUrl: string | null;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Board mode (§5). Optional until Agent C's Board model lands; then always set. */
  mode?: BoardMode;
  /** Board field, e.g. "Biology". */
  field?: string | null;
  /** Board language (UI language set). */
  language?: Language;
}

/** Board is the §3 name for a drawing. */
export type BoardMetaDTO = DrawingMetaDTO;

export interface DrawingDTO extends DrawingMetaDTO {
  sceneData: SceneData;
  /** Ids of binary files stored for this drawing. */
  fileIds: string[];
  /** True if the drawing (or a folder above it) is in the trash. */
  inTrash: boolean;
  /** The caller's role on this board. Optional until Agent C ships access grants. */
  role?: BoardRole;
}

/** Live (not trashed) workspace contents plus workspace-level settings. */
export interface WorkspaceSnapshotDTO {
  folders: FolderDTO[];
  drawings: DrawingMetaDTO[];
  settings: SettingsDTO;
  /** Boards shared with this device by link (valid grants, newest open first). Optional until C lands it. */
  sharedWithMe?: (DrawingMetaDTO & { role: BoardRole })[];
}

export interface SettingsDTO {
  workspaceName: string;
}

/** Items the user put in the trash directly (their contents travel with them). */
export interface TrashDTO {
  folders: (FolderDTO & { deletedAt: string; folderCount: number; drawingCount: number })[];
  drawings: (DrawingMetaDTO & { deletedAt: string })[];
}

/** What a restore brought back, so the client can merge it without a reload. */
export interface RestoreResultDTO {
  folders: FolderDTO[];
  drawings: DrawingMetaDTO[];
  /** True if the original parent no longer exists and the item went to the root. */
  movedToRoot: boolean;
}

export type ActivityTypeDTO =
  | "FOLDER_CREATED"
  | "FOLDER_RENAMED"
  | "FOLDER_MOVED"
  | "FOLDER_DELETED"
  | "FOLDER_TRASHED"
  | "FOLDER_RESTORED"
  | "DRAWING_CREATED"
  | "DRAWING_RENAMED"
  | "DRAWING_MOVED"
  | "DRAWING_DUPLICATED"
  | "DRAWING_DELETED"
  | "DRAWING_TRASHED"
  | "DRAWING_RESTORED"
  | "DRAWING_IMPORTED"
  | "DRAWING_EDITED";

export interface ActivityDTO {
  id: string;
  type: ActivityTypeDTO;
  targetId: string;
  targetName: string;
  createdAt: string;
}

export interface SaveSceneResultDTO {
  version: number;
  updatedAt: string;
}

export interface FolderDeleteResultDTO {
  deletedFolderIds: string[];
  deletedDrawingIds: string[];
}

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: unknown };
}

export const updateShareSchema = z.object({
  visibility: z.enum(["PRIVATE", "SHARED"]),
  rotateToken: z.boolean().optional(),
  /** What a share link grants (default EDITOR). Rotating the token or going PRIVATE revokes grants. */
  shareRole: shareRoleSchema.optional(),
});

/** POST /api/drawings/:id/join → DrawingMetaDTO & { role }. Creates or refreshes this device's grant. */
export const joinBoardSchema = z.object({
  shareToken: z.string().trim().min(1).max(200),
});
export type JoinBoardInput = z.infer<typeof joinBoardSchema>;
export type JoinBoardResultDTO = DrawingMetaDTO & { role: BoardRole };

/** Board settings a user may change (mode, field, language). */
export const updateBoardContextSchema = z
  .object({
    mode: boardModeSchema,
    field: z.string().trim().max(60).nullable(),
    language: languageSchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

/**
 * Legacy: the share dialog's member form. Its role list stays OWNER/EDITOR/VIEWER
 * until the Prisma enum has COMMENTER; then Agent C switches to `upsertBoardMemberSchema`.
 */
export const upsertBoardMemberSchema = z.object({
  email: z.string().trim().email().max(160),
  role: boardRoleSchema,
});

export const upsertMemberSchema = z.object({
  email: z.string().trim().email().max(160),
  role: z.enum(["OWNER", "EDITOR", "VIEWER"]),
});

export const createCommentSchema = z.object({
  authorName: z.string().trim().min(1).max(60),
  body: z.string().trim().min(1).max(1000),
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  reaction: z.string().max(16).optional(),
});

export interface DrawingMemberDTO {
  id: string;
  email: string;
  role: BoardRole;
  createdAt: string;
}

export interface ShareSettingsDTO {
  drawingId: string;
  visibility: "PRIVATE" | "SHARED";
  shareToken: string | null;
  /** What the share link grants. Optional until C lands it. */
  shareRole?: ShareRole;
  members: DrawingMemberDTO[];
}

export interface DrawingCommentDTO {
  id: string;
  drawingId: string;
  authorName: string;
  body: string;
  x: number;
  y: number;
  reaction: string | null;
  resolved: boolean;
  createdAt: string;
}

export type ApiErrorCode =
  | "BAD_REQUEST"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VERSION_CONFLICT"
  | "FOLDER_NOT_EMPTY"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INTERNAL";

/* ----------------------------------------------------------------------------
 * Uploads (signed URLs, Agent C) and realtime tokens
 * ------------------------------------------------------------------------- */

export const UPLOAD_PURPOSES = ["board-file", "thumbnail", "cover"] as const;
export const uploadPurposeSchema = z.enum(UPLOAD_PURPOSES);
export type UploadPurpose = z.infer<typeof uploadPurposeSchema>;

const UPLOAD_LIMITS: Record<UploadPurpose, { maxBytes: number; mime: readonly string[] }> = {
  "board-file": { maxBytes: MAX_FILE_BYTES, mime: ALLOWED_FILE_MIME_TYPES },
  thumbnail: { maxBytes: MAX_THUMBNAIL_BYTES, mime: ["image/png", "image/jpeg", "image/webp"] },
  cover: { maxBytes: MAX_COVER_BYTES, mime: ALLOWED_COVER_MIME_TYPES },
};

/** POST /api/uploads → UploadTicketDTO. */
export const createUploadSchema = z
  .object({
    purpose: uploadPurposeSchema,
    drawingId: id.optional(),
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
    if (v.purpose === "board-file" && (!v.drawingId || !v.fileId)) {
      ctx.addIssue({ code: "custom", path: ["drawingId"], message: "board-file needs drawingId and fileId" });
    }
    if (v.purpose === "thumbnail" && !v.drawingId) {
      ctx.addIssue({ code: "custom", path: ["drawingId"], message: "thumbnail needs drawingId" });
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

/** POST /api/uploads/:assetId/complete. */
export interface UploadCompleteDTO {
  assetId: string;
  url: string;
  /** Set for thumbnails. */
  drawing?: DrawingMetaDTO;
  /** Set for folder covers. */
  folder?: FolderDTO;
}

/** POST /api/realtime/token. */
export const realtimeTokenRequestSchema = z.object({
  drawingId: id,
});
export type RealtimeTokenRequest = z.infer<typeof realtimeTokenRequestSchema>;

/** Alias: the response name Agent C uses. */
export type RealtimeTokenResponse = RealtimeTokenDTO;

export interface RealtimeTokenDTO {
  token: string;
  url: string;
  /** "board:<drawingId>". */
  documentName: string;
  role: BoardRole;
  expiresAt: string;
}
