import { handler, json } from "@/server/http";
import { listFolders } from "@/server/services/folders";
import { listDrawings } from "@/server/services/drawings";
import { getSettings } from "@/server/services/user";
import type { WorkspaceSnapshotDTO } from "@outpost/core/contracts";

/** Live workspace metadata (folders + drawing metadata, no scene data) and settings. */
export const GET = handler(async ({ userId }) => {
  const [folders, drawings, settings] = await Promise.all([
    listFolders(userId),
    listDrawings(userId),
    getSettings(userId),
  ]);
  const body: WorkspaceSnapshotDTO = { folders, drawings, settings };
  return json(body);
});
