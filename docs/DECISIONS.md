# Outpost — Architecture Decisions

ADR-lite: date · decision · why · alternatives considered. Newest last. Status is **Proposed** until you say "go", then **Accepted**.

---

### ADR-001 · 2026-12-05 · The orchestrator doc is the source of truth, and it stays where it is for now
- **Decision:** treat `docs/OUTPOST_ORCHESTRATOR.md` as the `docs/OUTPOST.md` that §8 mentions. Rename it to `docs/OUTPOST.md` in the Phase 1 commit so the sub-agent briefs resolve.
- **Why:** the briefs tell agents to "read `docs/OUTPOST.md`". One file and one name avoids drift.
- **Alternatives:** keep both files (they would drift apart); leave the briefs pointing at a missing file.
- **Status:** Accepted 2026-12-05.

### ADR-002 · 2026-12-05 · The canvas is the native SketchCanvas, not Excalidraw
- **Decision:** treat the existing native canvas (`SketchCanvas`, `canvas-types`, `vector-renderer`) as the canvas engine. `packages/canvas-kit` wraps it, not Excalidraw. Remove the Excalidraw wording from §4, §5 and §7 (`excalidrawAPI.setActiveTool`, `scrollToContent`, UIOptions). The behaviour those sections describe still applies: our own tool dock, no hand-drawn look, camera fit, bound arrows.
- **Why:** Excalidraw was already removed (`038e0d4`), and the §4 "must not look like Excalidraw" goal is mostly met. Bringing it back would be a regression.
- **Alternatives:** bring Excalidraw back to match the doc. Rejected: it means more work and a worse fit with the design system.
- **Status:** Accepted 2026-12-05. **Needs your confirmation**, because it changes the wording of the spec.

### ADR-003 · 2026-12-05 · Internal packages ship TypeScript source, with no build step
- **Decision:** every `packages/*` is a workspace package named `@outpost/<name>`. Its `exports` point at `.ts`/`.tsx` source. `apps/web` lists the packages in `transpilePackages`. `apps/realtime` runs them through `tsx`. No `tsc` build or `dist/` for internal packages.
- **Why:** this is the fastest dev loop and the lowest change from today. Next 16 supports it through `transpilePackages`, and Turbopack resolves pnpm workspace symlinks under the auto-detected root, which is the folder with `pnpm-lock.yaml`.
- **Alternatives:** compiled packages with `tsup` (more config, and watch processes in dev); TS project references (slower and more fragile with Next).
- **Status:** Accepted 2026-12-05.

### ADR-004 · 2026-12-05 · Phase 1 keeps `apps/web/src/` as it is
- **Decision:** `git mv` the remaining `src/` tree to `apps/web/src/` unchanged, with the same `@/*` alias. Do not restructure into `app/(app)/[workspace]` or `features/` in Phase 1.
- **Why:** Phase 1 must not change behaviour. The route restructure in §5 changes URLs, which is a product change and belongs to Agent B and C in Wave 1.
- **Alternatives:** move to the §5 layout now (larger diff, and the risk that URLs break).
- **Status:** Accepted 2026-12-05.

### ADR-005 · 2026-12-05 · Shared canvas types and DTOs go into `packages/core` during Phase 1
- **Decision:** create `@outpost/core` in Phase 1 with `canvas-types.ts` (today `src/drawing/canvas-types.ts`) and `contracts.ts` (today `src/lib/contracts.ts`). Agent A owns it from Wave 1.
- **Why:** `src/ai` (13 imports) and `src/collab` both need the canvas element types. Without a shared home, `@outpost/ai` would have to import from `apps/web`, which §5 forbids.
- **Alternatives:** put the types in `canvas-kit` (then the AI depends on a UI package); duplicate them (drift).
- **Status:** Accepted 2026-12-05.

### ADR-006 · 2026-12-05 · `packages/db` has no `server-only` import
- **Decision:** `@outpost/db` exports a plain Prisma client factory and singleton. The `import "server-only"` guard stays in a thin `apps/web/src/server/db.ts` wrapper that re-exports it.
- **Why:** `apps/realtime` (and later `apps/worker`) run under plain Node, where `server-only` throws. This is the cause of today's collab-server crash (STATUS debt #1).
- **Alternatives:** run realtime with `--conditions=react-server` (a hack that would surprise future readers).
- **Status:** Accepted 2026-12-05.

### ADR-007 · 2026-12-05 · One root `.env` in dev
- **Decision:** keep the single `.env` and `.env.test` at the repo root. `apps/web/next.config.ts` loads it with `dotenv` and resolves a relative `STORAGE_DIR` against the repo root. (`loadEnvConfig` from `@next/env` was tried and rejected: it resets Next's env cache, so build workers lost `DATABASE_URL`. Next keeps variables that `next.config` sets.) `packages/db/prisma.config.ts` and `apps/realtime` load the root file with `dotenv`. Production uses each host's own env settings.
- **Why:** your current `.env` keeps working without being moved or copied, and there is one place to edit.
- **Alternatives:** a `.env` per app (duplicated secrets); symlinks (fragile on Windows and in CI).
- **Status:** Accepted 2026-12-05.

### ADR-008 · 2026-12-05 · Rename the product to "Outpost" later
- **Decision:** Phase 1 renames only the package names (`@outpost/*`, root package `outpost`). User-visible strings, the cookie name and the IndexedDB names keep "SketchAI" until Wave 1 Agent B handles UI copy, and Agent C handles the cookie and IndexedDB key migration.
- **Why:** renaming persisted keys loses users' local data unless it comes with a migration. Phase 1 is "no behaviour change".
- **Status:** Accepted 2026-12-05.

### ADR-009 · 2026-12-05 · Phase 1 lands as one move commit, not twelve
- **Decision:** the move (file moves, import rewrites, package manifests, config) is one commit. CI, README and docs are separate commits.
- **Why:** the planned steps 2–9 depend on each other: no single step builds without the rest. Commits that don't build break `git bisect`. Every file was moved with `git mv`, so `git log --follow` still finds its history.
- **Alternatives:** twelve commits, most of them red.
- **Status:** Accepted 2026-12-05.

### ADR-010 · 2026-12-05 · CI on Node 24
- **Decision:** CI uses Node 24 (the current LTS). PLAN.md said Node 20, which reached end of life in April 2026. The README still says Node 20+ is the minimum.
- **Status:** Accepted 2026-12-05.
