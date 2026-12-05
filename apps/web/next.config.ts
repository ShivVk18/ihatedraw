import { isAbsolute, resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import type { NextConfig } from "next";

// One .env at the repo root (ADR-007). Relative STORAGE_DIR keeps meaning "relative to
// the repo root", as it did before the monorepo move.
const repoRoot = resolve(__dirname, "../..");
// Plain assignments (not @next/env loadEnvConfig, which resets Next's env cache): Next
// detects variables set here and passes them on to its build and render workers.
loadDotenv({ path: resolve(repoRoot, ".env"), quiet: true });
const storageDir = process.env.STORAGE_DIR || "./storage";
process.env.STORAGE_DIR = isAbsolute(storageDir) ? storageDir : resolve(repoRoot, storageDir);

const nextConfig: NextConfig = {
  transpilePackages: ["@sketchdoc/ai", "@sketchdoc/canvas-kit", "@sketchdoc/core", "@sketchdoc/db", "@sketchdoc/storage", "@sketchdoc/ui"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
