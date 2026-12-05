/**
 * Resets the integration-test database (ihatedraw_test from the root .env.test):
 * drops the schema and applies every migration. Used by the vitest global setup and CI.
 */
import { resolve } from "node:path";
import { REPO_ROOT, assertThrowawayDb, dropPublicSchema, migrateDeploy, readEnvFile } from "./lib";

export async function resetTestDatabase(url?: string): Promise<string> {
  const target = assertThrowawayDb(url ?? readEnvFile(resolve(REPO_ROOT, ".env.test")).DATABASE_URL, "_test");
  await dropPublicSchema(target);
  migrateDeploy(target);
  return target;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  resetTestDatabase(process.env.TEST_DATABASE_URL).then(
    (u) => console.log(`Reset ${new URL(u).pathname.slice(1)}`),
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
