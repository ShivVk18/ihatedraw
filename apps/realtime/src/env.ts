import { fileURLToPath } from "node:url";
import { config } from "dotenv";

// One .env at the repo root (ADR-007). Imported first by server.ts so it runs
// before @sketchdoc/db reads DATABASE_URL.
config({ path: fileURLToPath(new URL("../../../.env", import.meta.url)), quiet: true });
