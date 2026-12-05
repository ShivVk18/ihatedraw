/** Re-exports of @sketchdoc/core (Agent A). Kept so existing imports stay unchanged; import from core in new code. */
export { BOARD_MODES, BOARD_ROLES, DEFAULT_USER_PROFILE, LANGUAGES, LEVELS, SHARE_ROLES, UPLOAD_PURPOSES, USE_CASES, USE_CASE_TO_MODE, boardModeSchema, boardRoleSchema, createUploadSchema, joinBoardSchema, languageSchema, levelSchema, modeForUseCase, realtimeTokenRequestSchema, shareRoleSchema, type BoardRole, type CreateUploadInput, type RealtimeTokenDTO, type RealtimeTokenRequest, type ShareRole, type UploadCompleteDTO, type UploadPurpose, type UploadTicketDTO, updateBoardContextSchema, updateShareSchema, updateUserProfileSchema, uploadPurposeSchema, useCaseSchema, userProfileSchema } from "@sketchdoc/core/contracts";
export { DISPLAY_NAME_MAX, FIELD_MAX, type BoardMode, type Language, type MeDTO, type UpdateUserProfileInput, type UseCase, type UserLevel, type UserProfile, type UserProfileDTO } from "@sketchdoc/core/profile";

/* ---- C-side helpers built on core (not shared contracts) ---------------- */
import {
  ALLOWED_COVER_MIME_TYPES,
  ALLOWED_FILE_MIME_TYPES,
  MAX_COVER_BYTES,
  MAX_FILE_BYTES,
  MAX_THUMBNAIL_BYTES,
  createDrawingSchema,
  updateDrawingSchema,
  type DrawingDTO,
  type DrawingMetaDTO,
  type ShareSettingsDTO,
  type WorkspaceSnapshotDTO,
} from "@sketchdoc/core/contracts";
import type { BoardMode, Language } from "@sketchdoc/core/profile";
import type { BoardRole, ShareRole, UploadPurpose } from "@sketchdoc/core/contracts";

export const UPLOAD_LIMITS: Record<UploadPurpose, { maxBytes: number; mime: readonly string[] }> = {
  "board-file": { maxBytes: MAX_FILE_BYTES, mime: ALLOWED_FILE_MIME_TYPES },
  thumbnail: { maxBytes: MAX_THUMBNAIL_BYTES, mime: ["image/png", "image/jpeg", "image/webp"] },
  cover: { maxBytes: MAX_COVER_BYTES, mime: ALLOWED_COVER_MIME_TYPES },
};

/** Core's drawing schemas already carry mode, field and language. */
export const createBoardSchema = createDrawingSchema;
export const updateBoardSchema = updateDrawingSchema;

export type BoardContext = { mode: BoardMode; field: string | null; language: Language };
export type BoardMetaDTO = DrawingMetaDTO & BoardContext;
export type BoardDTO = DrawingDTO & BoardContext & { role: BoardRole };
export type SharedBoardDTO = BoardMetaDTO & { role: BoardRole };
export type ShareSettingsWithRoleDTO = ShareSettingsDTO & { shareRole: ShareRole };
export type WorkspaceSnapshotWithSharedDTO = WorkspaceSnapshotDTO & { sharedWithMe: SharedBoardDTO[] };
