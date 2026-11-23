import { execSync } from "node:child_process";
import { config } from "dotenv";

/** Applies migrations to the test database once per run. */
export default function setup(): void {
  const env = config({ path: ".env.test", override: true, quiet: true }).parsed ?? {};
  execSync("npx prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, ...env },
  });
}
