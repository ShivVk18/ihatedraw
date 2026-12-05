/**
 * One-off: copies every blob under STORAGE_DIR to the R2 bucket, keeping the keys,
 * so rows created with the fs driver keep working after switching to STORAGE_DRIVER=r2.
 * Existing objects are skipped. Usage (env: STORAGE_DIR + R2_*):
 *   pnpm --filter @sketchdoc/storage copy:fs-to-r2 [--dry-run]
 */
import { readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { R2BlobStore } from "../src/r2-store";
import { KEY_RE } from "../src/keys";

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.isFile() && !entry.name.endsWith(".tmp")) yield full;
  }
}

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const root = resolve(env("STORAGE_DIR"));
  const r2 = new R2BlobStore({
    accountId: env("R2_ACCOUNT_ID"),
    accessKeyId: env("R2_ACCESS_KEY_ID"),
    secretAccessKey: env("R2_SECRET_ACCESS_KEY"),
    bucket: env("R2_BUCKET"),
    endpoint: process.env.R2_ENDPOINT || undefined,
  });
  let copied = 0;
  let skipped = 0;
  for await (const file of walk(root)) {
    const key = relative(root, file).split(sep).join("/");
    if (!KEY_RE.test(key) || (await r2.head(key))) {
      skipped++;
      continue;
    }
    if (!dryRun) await r2.put(key, await readFile(file));
    copied++;
    console.log(`${dryRun ? "would copy" : "copied"} ${key}`);
  }
  console.log(`${copied} copied, ${skipped} skipped`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
