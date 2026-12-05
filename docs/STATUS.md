# Outpost — Status

Maintained by the Orchestrator. Source of truth for the plan: `docs/OUTPOST.md` (ADR-001).

## Progress

| Wave | Agent | Task | Status | Branch | Blockers | Last update |
|---|---|---|---|---|---|---|
| Step 0 | Orchestrator | Codebase map, CONTRACTS, DECISIONS, Phase 1 plan | Done | `chore/monorepo` | — | 2026-12-05 |
| Step 0 | Orchestrator | Phase 1: monorepo move, no behaviour change | Done, merged to `main` (`0ad6e8a`) | — | Vercel Root Directory → `apps/web` (you, in the dashboard) | 2026-12-05 |
| Wave 1 | A · AI | Diagram engine (§7) | Merged to `main` (`f72f8ec`), 122 ai tests, 11 hand-written fixtures pass the geometry checks | — | Latency unverified (no key, ADR-020) | 2026-12-05 |
| Wave 1 | B · Product UI | New UI (§4) | Merged to `main` (`af35f88`); 29 E2E pass (1440 + 390 px), platform E2E passes, live sync via invite verified | — | Other AI panel modes (expand, explain) still use the old engine | 2026-12-05 |
| Wave 1 | C · Platform | Storage, profile, share grants, realtime auth (no sign-in) | Merged to `main` (`c8e303f`); two-device E2E passes; 4 reversible migrations | — | Dev DB not migrated yet (needs your OK); R2/Fly untested without accounts | 2026-12-05 |

## Wave 1 checkpoint (2026-12-05)

All three branches are merged. `pnpm check` 23/23, `pnpm test:int` 29/29, `pnpm build`, B's E2E 29 pass, C's two-device E2E passes. Open items: the dev DB is not migrated (needs your OK); R2, Fly and Gemini latency are unverified without accounts or a key; the old AI engine remains for expand/explain (removal is Wave 2).

## Baseline health (`main` @ `e9c43c3`, 2026-12-05)

| Check | Result |
|---|---|
| `pnpm typecheck` (`next typegen && tsc --noEmit`) | Pass |
| `pnpm lint` | Pass, 0 problems |
| `pnpm test` (Vitest) | Pass, 2 files, 34 tests (AI pipeline only) |
| `pnpm collab:dev` | **Crashes on start**: see tech debt #1 |
| CI | **None**: no `.github/` folder |
| E2E | **None**: Playwright is installed but there is no config, no specs, and no `test:e2e` script (the README mentions one) |

Size: 181 tracked files, about 29.6k lines of TS/TSX/CSS, excluding the lockfile. 101 commits.

## Health after Phase 1 (`chore/monorepo`, 2026-12-05)

| Check | Result |
|---|---|
| `pnpm check` (typecheck + lint + test, 16 Turbo tasks, 8 packages) | Pass. Lint has 0 problems; tests 34/34, the same as baseline |
| `pnpm build` | Pass, the same 30 routes as baseline |
| `pnpm dev` | Web and realtime both start |
| Realtime server | **Starts and syncs** (debt #1 fixed): two pages on a shared board exchange Yjs frames |
| `prisma migrate status` from `packages/db` | "Database schema is up to date", so the 3 migrations moved without checksum drift |
| Smoke test, baseline (`main` on :3300) vs. new (:3100) | 21/21 checks pass on both: 6 workspace pages, folder and board CRUD, rename, draw → autosave → reload, image upload and fetch, thumbnail, trash and restore for boards and folders, activity feed, no page errors |
| Screenshots, dashboard and board at 1440 px, before vs. after | 0.00% of pixels differ, so the Tailwind `@source` change dropped no styles |
| CI | `.github/workflows/ci.yml` runs `pnpm check` on PRs and on pushes to `main` |
| Not verified | AI generation (needs a Gemini key; that code moved without logic changes) and PNG/SVG/JSON export (client-only; the code moved unchanged) |

## Where the orchestrator doc (§1) is out of date

Wave planning has to account for these. They do not block Phase 1.

| §1 says | Actual state of the code |
|---|---|
| Canvas is Excalidraw | **Excalidraw was removed** (`038e0d4`, `18532c0`). The canvas is a native SVG canvas: `src/drawing/SketchCanvas.tsx` (1.8k lines, 18 tools), `vector-renderer.ts`, and its own element model in `canvas-types.ts`. The element JSON is compatible with the old Excalidraw scene data. |
| "UI looks like Excalidraw" | Mostly fixed by `47c53cf`. The §4 tokens are already in `globals.css` (`--bg-app`, `--ink-*`, `--accent-blue`, `--agent`, …), the fonts are Inter Tight + JetBrains Mono, and the DS components exist (`agent-pill`, `composer`, `hatch-bar`, `pill-nav`, `segmented-control`, `status-chip`, `tool-dock`, `mono-label`, `ds-card`, `panel`). The Kalam handwritten font is still used for stickies. Token names differ slightly from §4 (`--border-base` and `--accent-blue`, because shadcn already uses `--border` and `--accent`). |
| Doc panel does not exist | A read-only **Spec panel** exists (`src/drawing/SpecDocPanel.tsx`, `spec-doc.ts`). It derives numbered sections from canvas groups and boxes, links them to the selection, and offers "copy markdown" / "copy tickets". The canvas, split and doc view toggle exists too. Nothing is persisted. |
| AI uses Gemini with the user's own key | True. The key is held in memory (`src/ai/key-store.ts`, Zustand) and **Gemini is called directly from the browser** (`src/ai/providers.ts`). There is also an OpenAI-compatible custom provider. |
| Every API "works" | The Next.js app works. The collab server does not start (debt #1). |
| `pnpm db:seed` README bug | Confirmed: the script and the seed file were removed in `43f3cea`. The README also lists `pnpm test:e2e`, which does not exist. |

## Map of what exists (paths as of `main` before Phase 1; see README → Architecture for the new layout)

### App routes (`src/app`)
- `(workspace)/`: `/` dashboard, `/folders/[folderId]`, `/projects`, `/recent`, `/favorites`, `/trash`, `/settings`. The layout is `WorkspaceLayout` with the sidebar and the ⌘K palette.
- `d/[drawingId]`: the full-screen board (`EditorShell` → `DrawingEditor`).
- `api/`: REST handlers that call services:
  - `drawings`: CRUD, `scene`, `open`, `duplicate`, `trash`, `restore`, `share`, `comments`, `thumbnail`, `files/[fileId]`
  - `folders`: CRUD, `cover`, `trash`, `restore`
  - `trash`, `activity`, `settings`, `workspace`

### Modules
| Path | What it is | Couples to |
|---|---|---|
| `src/ai/` (≈9k lines) | Gemini client, prompts, schema and validator, ELK layout and routing, compiler to canvas elements, streaming and step-by-step construction (pause, skip, replay, undo), NL edit commands (`commands/`, 1.4k-line executor), geometry checks. **4 React UI files**: `AIStudioPanel`, `AskSketchAIBar`, `AICommandPalette`, `AICursorOverlay`. | `@/drawing/canvas-types` (13 imports), `@/components/ui`, `@/local/persistence` (`construction-prefs.ts`), Zustand (`key-store.ts`) |
| `src/drawing/` | The board: `DrawingEditor` (1.2k lines: autosave, undo, snapshots, export), `SketchCanvas`, toolbars and inspector, `save-queue`, `io` (PNG/SVG/JSON), `bindings` (arrow binding geometry), the Spec panel | `@/ai/*`, `@/collab/*`, `@/components/ui`, `@/local`, `@/lib` |
| `src/collab/` | `yjs-room.ts` (Yjs + Hocuspocus provider + y-indexeddb), `LiveCursors`, `CommentsOverlay`, `ShareDialog` | `@/drawing/canvas-types`, `@/components/ui`, `@/lib/contracts` |
| `src/workspace/` | Zustand store, folder tree, drag and drop, dashboard, sidebar, cards, palette, `EditorShell` | most other modules |
| `src/components/ui/` | shadcn (radix-nova) + the Outpost DS components | `@/lib/utils` only |
| `src/lib/` | `contracts.ts` (Zod DTOs and constants), `api-client.ts`, `notifications.ts` (sonner), `utils.ts` (`cn`) | none |
| `src/local/` | Dexie: offline cache, version snapshots, sync queue, preferences | `@/lib/contracts` |
| `src/server/` | `db.ts` (Prisma 7 + `pg` adapter, `server-only`), services (drawings, folders, trash, activity, collaboration, user, visibility, mappers), `storage/blob-store.ts` (local filesystem), `http.ts` (route helpers, the `sketchai_uid` device cookie) | Prisma client generated into `src/generated/prisma` |
| `server/collab-server.ts` | Standalone Hocuspocus server on `COLLAB_PORT` (default 1234). Checks the visibility and share token in Postgres. | `../src/server/db` |
| `prisma/` | Schema with User, Folder, Drawing, DrawingMember, DrawingComment, DrawingFile, Activity. 3 migrations. | none |

### Environment variables in use
`DATABASE_URL`, `STORAGE_DIR` (default `./storage`), `COLLAB_PORT` (default 1234), `NEXT_PUBLIC_COLLAB_WS_URL` (default `ws://localhost:1234`), `NODE_ENV`. Only the first two are in `.env.example`.

## Tech debt (prioritised)

1. **The collab server cannot start.** `server/collab-server.ts` imports `src/server/db.ts`, which does `import "server-only"`. Outside Next's `react-server` condition, that package throws. Real-time collaboration has never worked in this build. **Fixed in Phase 1** (ADR-006).
2. **No CI and almost no tests.** `992b5d8` deleted 33 test files (server services, save queue, persistence, tree, notifications). Only the AI pipeline is tested. Phase 1 added CI. Restoring tests belongs to each agent's Wave 1 scope.
3. **Gemini is called from the browser with the user's key.** §6 wants server-side calls with a shared key and quotas. Agent A + C, Wave 2.
4. **Local-disk blob storage** (`FileSystemBlobStore`) and a separate WebSocket server cannot run on Vercel. Agent C, Wave 1. The `BlobStore` interface is already abstract, so swapping in R2 is cheap.
5. **Identity is a per-device cookie** (`sketchai_uid`) with an in-memory `ensureUser` cache. `DrawingMember` uses free-text emails that are not tied to users. Agent C, Wave 1.
6. **The Spec panel is derived and read-only.** No DocState, no ElementLink persistence. Agent C + B, Wave 2.
7. **Large files**: `SketchCanvas.tsx` (1.8k lines), `commands/executor.ts` (1.4k), `DrawingEditor.tsx` (1.2k). They are risky to change in parallel, so ownership is split along them in Wave 1.
8. **README drift**: `db:seed`, `test:e2e`, "single local user" text, and the SketchAI name. Phase 1 fixed `db:seed`, `test:e2e` and the scripts table. The Outpost rename happens later (ADR-006).
9. **Old naming** in code: the `sketchai_uid` cookie, `sketchai_yjs_*` IndexedDB names, `AskSketchAIBar`. A rename changes persisted keys, so it gets its own migration later, not Phase 1.
10. **The `--accent`/`--border` token clash** with shadcn. Agent B decides the final token naming in Wave 1.
