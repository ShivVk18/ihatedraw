import { rm } from "node:fs/promises";
import { db } from "@/server/db";
import { getCurrentUserId } from "@/server/services/user";

/** Wipes all tables and blob storage, then returns the local user id. */
export async function resetWorkspace(): Promise<string> {
  await db.$executeRawUnsafe(
    `TRUNCATE "Activity", "DrawingFile", "Drawing", "Folder" RESTART IDENTITY CASCADE`,
  );
  await rm(process.env.STORAGE_DIR ?? "./.storage-test", { recursive: true, force: true });
  return getCurrentUserId();
}
