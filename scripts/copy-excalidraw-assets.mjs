// Copies Excalidraw's font assets into /public so the editor works offline
// (window.EXCALIDRAW_ASSET_PATH points at /excalidraw-assets/).
import { cpSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const src = join(process.cwd(), "node_modules", "@excalidraw", "excalidraw", "dist", "prod", "fonts");
const dest = join(process.cwd(), "public", "excalidraw-assets", "fonts");

if (!existsSync(src)) {
  console.error(`[excalidraw-assets] fonts not found at ${src}`);
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log(`[excalidraw-assets] copied fonts -> ${dest}`);
