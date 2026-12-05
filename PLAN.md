# PLAN

## Orchestrator — Phase 1: monorepo move, no behaviour change

**Goal (§10 Step 0.3):** move the app into a pnpm + Turborepo monorepo without changing what users see.
**Done when:**
- `pnpm dev` runs web and realtime together.
- Every current feature works.
- CI runs typecheck, lint and test.

**Status:** done and verified 2026-12-05; see docs/STATUS.md → "Health after Phase 1".
**Branch:** `chore/monorepo`, merged to `main` after verification. History is kept with `git mv`.

### Target layout after Phase 1

```
ihatedraw/                          (root package renamed "outpost")
├─ apps/
│  ├─ web/                          Next.js app; src/ kept as is (ADR-004)
│  │  ├─ src/app, drawing, workspace, local, server, lib/{api-client,notifications}.ts
│  │  ├─ src/ai/                    UI only: AIStudioPanel, AskSketchAIBar, AICommandPalette,
│  │  │                             AICursorOverlay, key-store (Zustand), construction-prefs (Dexie I/O)
│  │  ├─ src/server/db.ts           `import "server-only"; export * from "@outpost/db"` (ADR-006)
│  │  ├─ public/, components.json, next.config.ts, eslint.config.mjs, tsconfig.json, vitest.config.mts
│  └─ realtime/                     from server/collab-server.ts; runs with tsx; imports @outpost/db
├─ packages/
│  ├─ core/                         canvas-types.ts, contracts.ts          (ADR-005)
│  ├─ ai/                           src/ai logic + commands/ + __tests__/; new config.ts (see step 5)
│  ├─ db/                           prisma/ (schema + 3 migrations), prisma.config.ts, src/index.ts,
│  │                                src/generated/ (gitignored)
│  ├─ ui/                           src/components/ui/* + lib/utils.ts (cn)
│  ├─ canvas-kit/                   collab/{yjs-room,LiveCursors,CommentsOverlay,ShareDialog}, bindings.ts
│  └─ config/                       tsconfig/{base,nextjs,library}.json
├─ docs/                            OUTPOST.md (renamed, ADR-001), STATUS, CONTRACTS, DECISIONS
├─ .github/workflows/ci.yml
├─ package.json  pnpm-workspace.yaml  turbo.json  .env(.example)  PLAN.md  README.md
```

`packages/ui` and `packages/core` are not on the §10 Step 0 list. Both are needed so that packages never import from `apps/web`, which §5 forbids:
- `canvas-kit`'s collab UI imports the shadcn components.
- `ai` and `canvas-kit` both need the canvas element types.

The other §5 packages (`doc-kit`, `storage`, `integrations`, `apps/worker`) are created later by their owning agents.

### Steps (one commit each, so any step can be reverted)

1. **Workspace scaffolding.**
   - `pnpm-workspace.yaml` gets `packages: [apps/*, packages/*]` and keeps the existing `allowBuilds`.
   - Add `turbo` to the root devDeps and add `turbo.json` with these tasks:
     - `dev` (persistent, not cached)
     - `build` (depends on `^build` and `db:generate`)
     - `typecheck`, `lint`, `test` (each depends on `db:generate`)
     - `db:generate`
   - Root scripts become `turbo run <task>`. The root keeps `db:*` passthroughs (`pnpm --filter @outpost/db …`).
   - `packages/config` holds the shared tsconfig: strict, `moduleResolution: bundler`, and the current compiler options.
2. **Move the web app.** `git mv src public components.json next.config.ts eslint.config.mjs tsconfig.json vitest.config.mts → apps/web/`. Dependencies are split from the root `package.json` into `apps/web/package.json`; versions are unchanged. `@/*` still resolves to `./src/*`.
3. **`packages/db`.**
   - `git mv prisma prisma.config.ts → packages/db/`.
   - The generator output changes to `packages/db/src/generated/prisma` (gitignored).
   - `src/index.ts` holds today's `db.ts` without `server-only`.
   - `apps/web/src/server/db.ts` becomes the guarded re-export, and the 7 `@/generated/prisma` imports become `@outpost/db/client`.
   - The migrations folder moves byte-for-byte, so `_prisma_migrations` checksums still match and no new migration is created.
4. **`packages/core`.** `git mv` `drawing/canvas-types.ts` and `lib/contracts.ts`. Every `@/drawing/canvas-types` and `@/lib/contracts` import is rewritten by a codemod (`sed` over the import paths only).
5. **`packages/ai`.**
   - `git mv` every non-React file and `commands/` and `__tests__/`.
   - Pure types and constants are split out of `key-store.ts` and `construction-prefs.ts` into `packages/ai/src/config.ts`: `AIProviderId`, `GenerationQualityMode`, `AI_PROVIDERS`, the model constants, `resolveModelForQuality`, `isHigherLatencyModel`, `AIConstructionPreferences`, `DEFAULT_CONSTRUCTION_PREFS`, and `isReducedMotionActive`.
   - The web copies of `key-store.ts` and `construction-prefs.ts` keep `useBYOKStore` and `load/saveConstructionPrefs`, and re-export the rest, so their importers stay unchanged.
   - This is the only step that edits code beyond import paths.
6. **`packages/ui`.** `git mv components/ui` and `lib/utils.ts`. `globals.css` gains `@source "../../../../packages/ui/src"`, plus the same for `canvas-kit`, so Tailwind 4 still finds their classes. This needs a visual check (see Verification).
7. **`packages/canvas-kit`.** `git mv collab/*` and `drawing/bindings.ts`. The ai test that imports `bindings` gets `@outpost/canvas-kit` as a devDependency.
8. **`apps/realtime`.** `git mv server/collab-server.ts → apps/realtime/src/server.ts` and import `@outpost/db`. This fixes the startup crash (STATUS debt #1). Scripts: `dev` is `tsx watch src/server.ts`; `start` is `tsx src/server.ts`.
9. **Env (ADR-007).**
   - `next.config.ts` calls `loadEnvConfig` on the repo root and sets `transpilePackages: ["@outpost/*" packages]`. The existing Tailwind turbopack rule stays.
   - `prisma.config.ts` and realtime load the root `.env` with `dotenv`.
   - Add `COLLAB_PORT` and `NEXT_PUBLIC_COLLAB_WS_URL` to `.env.example`.
10. **Vercel.** `vercel-build` moves to `apps/web`. It runs `prisma migrate deploy` through the db package, then `next build`. The Vercel project's **Root Directory must change to `apps/web`** in the dashboard. That is a manual step for you; I'll list it in the PR.
11. **CI.** `.github/workflows/ci.yml` runs on PRs and on pushes to `main`:
    - pnpm 11 and Node 20 with the pnpm cache
    - `pnpm install --frozen-lockfile`
    - `pnpm turbo run typecheck lint test`
    - No Postgres is needed, because current tests are pure.
12. **Docs.**
    - Rename `docs/OUTPOST_ORCHESTRATOR.md` to `docs/OUTPOST.md`.
    - README: remove the `pnpm db:seed` line, fix the scripts table (drop `test:e2e`, add `pnpm dev` = web + realtime), and update the architecture tree.
    - Add `.pnpm-store/` to `.gitignore`. It is currently untracked in the repo root.

### Verification before merge
- `pnpm install --frozen-lockfile` works from a clean clone.
- `pnpm typecheck && pnpm lint && pnpm test` pass, with 34/34 tests, the same as the baseline.
- `pnpm build` passes for `apps/web`.
- `pnpm dev` starts web on :3000 and realtime on :1234. Realtime logs "listening" (it crashes today).
- Smoke test on `next start` :3100, not your :3000:
  - Dashboard, folders, recent, favorites, trash, settings, ⌘K
  - Create, rename, move and trash/restore a drawing and a folder
  - Draw, autosave, reload, and the change is still there
  - Image paste and thumbnail
  - PNG, SVG and JSON export and import
  - AI generation with a Gemini key, including pause, skip, replay and undo
  - Spec panel and the view toggle
  - Share link plus two browser windows showing live cursors (this has never worked, so it is a new pass, not a regression)
- Screenshots of the dashboard and a board before and after, at 1440 px, to confirm that the Tailwind `@source` change dropped no styles.

### Risks and mitigations
| Risk | Mitigation |
|---|---|
| Tailwind classes inside packages are no longer scanned, so styles go missing | `@source` directives plus the before/after screenshots |
| Turbopack does not resolve workspace packages | Turbopack auto-detects the root from `pnpm-lock.yaml`, plus `transpilePackages`. If that fails, set `turbopack.root` to the repo root (Next 16 docs, `turbopack.md` § Root directory). |
| Prisma migration history mismatch | The folder moves byte-for-byte; check with `prisma migrate status` against the dev DB |
| Your running `next dev` on :3000 breaks during the move | **You'll need to stop it and run `pnpm install && pnpm dev` from the root after the merge.** I won't touch your :3000 process. |
| Vercel deploy breaks until the Root Directory is changed | Called out in the PR, and done just before the merge |
| `pnpm-lock.yaml` churn | Versions stay pinned; one lockfile commit |

### Out of scope for Phase 1
- The §5 route restructure.
- The Outpost rename of UI copy, cookie and IndexedDB keys (ADR-008).
- Restoring the deleted tests.
- R2, auth, and deployment of realtime.

## Agent A
_Written by Agent A before Wave 1._

## Agent B
_Written by Agent B before Wave 1._

## Agent C
_Written by Agent C before Wave 1._
