import { resetTestDatabase, testDatabaseUrl } from "@sketchdoc/db/testing";

/** Once per `pnpm test:int` run: a fresh, fully migrated ihatedraw_test. */
export default async function setup(): Promise<void> {
  await resetTestDatabase(testDatabaseUrl());
}
