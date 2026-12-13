/**
 * Loads ELK on first use. The library is larger than the rest of the app's
 * JavaScript together, and only diagram layout needs it, so nothing may import
 * it statically.
 */
import type { ELK } from "elkjs/lib/elk-api";

let instance: Promise<ELK> | null = null;

export function getElk(): Promise<ELK> {
  instance ??= import("elkjs/lib/elk.bundled.js").then(
    (m) => new m.default(),
    (err: unknown) => {
      // A failed download (offline, redeploy) must not break every later layout.
      instance = null;
      throw err;
    },
  );
  return instance;
}

/** Starts the download early, e.g. while the model is still writing. */
export function preloadElk(): void {
  void getElk().catch(() => undefined);
}
