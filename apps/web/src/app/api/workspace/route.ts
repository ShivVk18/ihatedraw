import { handler, json } from "@/server/http";
import { listFolders } from "@/server/services/folders";
import { listDrawings } from "@/server/services/drawings";
import { getSettings } from "@/server/services/user";
import { listSharedWithMe } from "@/server/services/grants";
import type { WorkspaceSnapshotWithSharedDTO } from "@/server/contracts-local";

/** Live workspace metadata (folders + drawing metadata, no scene data), settings, and boards shared with this device. */
export const GET = handler(async ({ userId }) => {
  const [folders, drawings, settings, sharedWithMe] = await Promise.all([
    listFolders(userId),
    listDrawings(userId),
    getSettings(userId),
    listSharedWithMe(userId),
  ]);
  const body: WorkspaceSnapshotWithSharedDTO = { folders, drawings, settings, sharedWithMe };
  return json(body);
});
