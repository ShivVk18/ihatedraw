/**
 * Blob key layout. Every blob of a board lives under `drawings/<id>/` and every
 * blob of a folder under `folders/<id>/` (existing keys keep this layout).
 */
export const KEY_RE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)*$/;

export function assertValidKey(key: string): void {
  if (!KEY_RE.test(key) || key.includes("..")) throw new Error(`Invalid blob key: ${key}`);
}

export const storageKeys = {
  boardPrefix: (drawingId: string) => `drawings/${drawingId}`,
  boardFile: (drawingId: string, fileId: string) => `drawings/${drawingId}/files/${fileId}`,
  thumbnail: (drawingId: string, stamp: string) => `drawings/${drawingId}/thumb-${stamp}.png`,
  folderPrefix: (folderId: string) => `folders/${folderId}`,
  cover: (folderId: string, stamp: string, ext: string) => `folders/${folderId}/cover-${stamp}.${ext}`,
};
