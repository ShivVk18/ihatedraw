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

## Agent B — Wave 1: New UI (§4), plain-language labels, onboarding, canvas handle

**Branch:** `agent/ui` (worktree `../outpost-ui`). **Status:** Wave 1 implemented 2026-12-05, not merged. `pnpm check` green; Playwright 27 passed / 1 skipped (desktop 1440 + mobile 390) on `ihatedraw_ui_e2e`. Open: AIStudioPanel → `@outpost/ai/diagram` after agent/ai merges; mocks for C's `/api/me`, invite join and signed uploads swap in one file each.
**Done when (§10):** no screen shows a hand-drawn or default look; every screen passes the three-person test; Playwright smoke tests pass; screenshots of every screen at 1440 and 390 px.
**Contracts I publish / requests I make:** `docs/CONTRACTS.md` → "From Agent B" and "Requests".

### 1. Audit: current UI vs §4

Checked by reading the code and by screenshots of `next start -p 3500` at 1440 and 390 px (dashboard + a board with a box and a sticky).

| Area | Done (keep) | Missing / wrong (Wave 1 delta) |
|---|---|---|
| Tokens | Every §4 colour, radius, shadow, the hatch, 22 px dot grid, motion keyframes (`agent-in` 0.96 → 1) are in `apps/web/src/app/globals.css`. Inter Tight + JetBrains Mono load. Dark theme exists. | Tokens live in the app, not `packages/ui`. **Two vocabularies** in use: DS (`ink`, `line`, `panel`, `brand`) and legacy aliases (`hairline` 116 lines, `surface` 83, `sunken` 37, `faint` 32, `muted-foreground` 138) across ~35 files. §4 names `--accent`/`--border` are renamed (`--accent-blue`, `--border-base`) because shadcn owns them. 38 hard-coded hex values outside tokens (SketchCanvas 15, AssetsPopover 6, RightInspector 5 swatches, vector-renderer 5, …). |
| Contrast | Most pairs pass (white on accent 5.17, lime on ink 13.99, status chips ≥ 4.87). | `--ink-4 #6B6F79` is **4.30:1 on `--bg-app`** and 4.49 on `--bg-muted`: fails 4.5:1. It is used for meta text on the app background. |
| DS components | `packages/ui`: agent-pill, composer, hatch-bar, mono-label, ds-card, panel, pill-nav, segmented-control, status-chip, tool-dock. Real buttons, aria-labels, 2 px focus ring. | ToolDock is vertical only (overlaps at 390 px), no roving focus. Composer has no "command chips" slot and its defaults are tech/agent copy ("Tell the agent what to change…", "Generate board + spec"). |
| Dashboard | Pill nav, mono kicker, display headline, dark command bar, chips, recent boards with split thumbnails + status chip, hatch progress panel, dark agent alert card. | All copy is software-only: "What are we shipping today?", chips `/system-design /erd-from-prisma /user-flow /prd`, "Generate board + spec", "no spec", "From board to shipped", "Boards with a spec", "Review spec". Nothing follows a mode or field. Logo says "sketchai". |
| Board | Top bar (back, logo, mono breadcrumb, synced chip, view switch, avatars incl. AI, history, Export, Share, more), left tool dock, dark composer at the bottom, doc panel ~420 px with numbered linked sections and accent highlight. | View switch says "Spec doc"; panel kicker "SPEC · LINKED TO CANVAS"; footer "Create tickets" / "Copy PR description" for everyone. Tool dock: "Card", "Connector", "AI Create". **Sticky text renders in Kalam (handwritten)**: the one remaining hand-drawn look; the inspector calls the serif font "Sketch". At 390 px the tool dock collides with the zoom bar and composer, the dock is clipped, and the title truncates to "pho…". Agent-in animation is triggered by an `ai_` id prefix (fragile). |
| Doc panel | Read-only, derived from canvas (`spec-doc.ts`), links both ways, typing caret while the agent works. | Labels only (see §3). Persistence is Wave 2 (C + B). |
| Onboarding | — | Does not exist. No profile, no mode, no field. Settings holds only `workspaceName`. |
| AI UI (`src/ai/*`) | Works (Create panel, ask bar, ⌘K AI palette, AI cursor). | Copy: "AI Create", "SketchAI", "nodes", "Creating nodes…", "BYOK settings". |
| Tests | — | No Playwright config or specs. |

### 2. Key choices

1. **Token naming (resolves STATUS debt #10):** the CSS variables become the **§4 names verbatim** (`--accent`, `--accent-soft`, `--accent-hover`, `--border`, `--border-strong`, `--bg-*`, `--ink*`, `--agent`, …). shadcn's hover wash moves from `--accent` to a new `--hover` token, and the ~16 shadcn files in `packages/ui` that use `bg-accent`/`focus:bg-accent` change to `bg-hover`. `--border` needs no change in meaning: shadcn's `--border` is already `#E1E2E7`. The legacy aliases (`hairline`, `surface`, `sunken`, `faint`, `canvas`, `brand*`, `line*`, `muted-bg`) are removed by a codemod, so there is **one vocabulary**. Values do not change, so the migration must be **pixel-identical** (checked by screenshot diff).
2. **Mode drives labels, never features.** One `useLabels()` hook (in `@outpost/ui/labels`) reads the board's mode and returns plain words by default, tech words only in Tech mode (§3 table). All user-visible copy goes through it, so Hindi (Wave 2) becomes a new dictionary, not a rewrite.
3. **Mode source, in order:** `board.mode` (once C adds it) → the user's profile `useCase` mapped to a mode → `"personal"` (plain words). Optional "Use technical words" switch in Settings overrides to tech labels for engineers in Team mode.
4. **Onboarding is a client-side gate**, not `proxy.ts` (C will likely own proxy for auth). `WorkspaceProvider` loads the profile; if it is not onboarded it routes to `/welcome`. Every step is skippable; Settings can change everything later.
5. **No URL or folder restructure in Wave 1.** The §5 `app/(app)/[workspace]` routes depend on C's orgs/workspaces; doing it now would collide with C's rebases. New code goes into `apps/web/src/features/{profile,onboarding,dashboard,board}`; old folders stay. The only new URL is `/welcome`.
6. **Canvas handle lives in `@outpost/canvas-kit/handle`**: a thin adapter over today's `SketchCanvasAPI` (no SketchCanvas rewrite), plus a typed in-memory mock for A's tests. A owns timing (80 ms/node, skeletons); the handle owns primitives (insert with appear animation, transactions = one undo step, camera, tools). Interface in CONTRACTS.
7. **Handwriting goes.** Font family 1 (Kalam) renders as Inter Tight for old and new boards; Kalam stops loading; the inspector's "Sketch" option is renamed "Serif".

### 3. Naming and copy plan

Product name: **Outpost** everywhere visible (logo wordmark, `<title>`, aria-labels "Outpost home", AI palette, export file `generator` field stays as data). Persisted keys (`sketchai_uid`, `sketchai_local`, `sketchai_yjs_*`, the `sketchai:pending-prompt:` sessionStorage key) are **not** renamed (ADR-008, C's job).

| Concept | Default | Study / Teaching / Research / Personal | Tech | Where it shows |
|---|---|---|---|---|
| Doc beside the canvas | **Doc** | **Notes** | Spec | view switch, doc kicker "DOC · LINKED TO CANVAS", empty states, dashboard chips |
| Card | **Box** | Box | Node | tool dock, AI status ("Added 6 boxes"), doc section tags |
| Connector | **Arrow** | Arrow | Edge | tool dock ("Arrow", free arrow becomes "Line arrow"), AI status |
| Agent output | **Changes** | Changes | Ops | AI panel, undo toast |
| Export to tasks | **Checklist** / **Send to…** | Checklist | Tickets | doc footer |
| The AI | **Outpost** ("Ask Outpost…") | same | agent | composer placeholder; the `agent` pill and lime styling stay (§4) |

Per-mode copy (dashboard + doc footer, from §4):

| Mode | Headline | Progress panel | Doc footer buttons |
|---|---|---|---|
| default / personal / design / something else | "What are we working on, {name}?" | "Recently finished" | "Copy as checklist", "Export PDF / Word"* |
| study | "What are you learning today?" | "Revision streak" (days with an edited board; flashcards shown from Wave 3) | "Make flashcards"*, "Make a quiz"*, "Export PDF / Word"* |
| teaching | "What are we teaching today?" | "Recently finished" | "Copy as checklist", "Export PDF / Word"* |
| research | "What are you researching?" | "Recently finished" | "Export with citations"*, "Copy as Markdown" |
| team | "What are we shipping?" | "From board to shipped" | "Send to tasks" (copies a checklist in Wave 1), "Copy summary" |
| business | "What are we working on, {name}?" | "Recently finished" | "Export plan"*, "Copy as checklist" |
| tech | "What are we shipping?" | "From board to shipped" | "Create tickets", "Copy PR description" (today's behaviour) |

\* Not built until later waves: shown **disabled with a "Coming soon" tooltip** only if the human wants the slot visible; otherwise hidden (open question 3).

Dashboard command bar: label "Make a board", placeholder "Paste your notes or describe what you need" (photo/PDF drop is Wave 2, so the copy does not promise it yet), submit "Make a board". Chips by **field** (fallback by mode): Biology `/krebs-cycle /cell-division /lab-report`; Business `/swot /customer-journey /pitch`; Tech `/system-design /erd /user-flow`; everyone `/mind-map /timeline /plan /study-sheet`. Each chip pre-fills a plain sentence, e.g. "Mind map of …".

Board composer placeholder: "Ask Outpost to organise, explain or draw…" (tech: "Tell the agent what to change…"). Kicker on dashboard: "SAT 5 DEC · 1 BOARD CHANGED THIS WEEK" stays (mono, plain).

**Jargon guard:** a unit test renders every label set for non-tech modes and fails if any value matches `/\b(spec|node|edge|ops|ticket|PR|BYOK)\b/i`; a Playwright check does the same on the rendered dashboard and board text.

### 4. Screens and what changes

| Screen | Route | Changes |
|---|---|---|
| Onboarding (new) | `/welcome` | 4 steps on one route, progress hatch bar, Back / Skip / Continue. (1) **Use**: "What do you mostly use Outpost for?" 9 option cards + optional "What should we call you?". (2) **Field**: free text with suggestions filtered by use (Biology, Medicine, Computer science, Commerce, Law, Arts, …). (3) **Level**: School · College · Working (professional) · Teaching. (4) **Language**: English · हिन्दी · Hinglish · Other, with "Outpost answers in the language you write in". Finish → dashboard with that mode. |
| Dashboard | `/` | Mode headline with name, "Make a board" bar, field chips, progress panel by mode, status chips "doc · none/changed/synced" relabelled via `useLabels`, Outpost logo. |
| Board | `/d/[id]` | View switch Canvas · Split · Doc/Notes/Spec; doc kicker/footer by mode; tool dock labels + horizontal layout under 640 px; composer copy + quick commands ("Make a diagram", "Explain", "Organise"; they prefill the existing AI panel in Wave 1); no Kalam; canvas defaults from tokens; agent pill "drawing…" while busy. |
| Folder / Projects / Recent / Favorites / Trash | existing | Copy pass ("drawing" → "board" in user text, Outpost name), token codemod only. |
| Settings | `/settings` | New "You" section: name, use, field, level, language, "Use technical words", "Lite mode" (stored; behaviour Wave 2). |
| Share dialog, comments, AI panel, ⌘K | overlays | Copy pass through `useLabels`; "AI Create" → "Make a diagram"; "BYOK settings" → "Your AI key". |

### 5. Canvas handle (for Agent A's animated insertion)

Full interface in CONTRACTS → "From Agent B". Summary:
- **Read:** `getElements`, `getSelectedIds`, `getViewport`, `getContentBounds(ids?)`, `findFreeSpace(size, {side})` so new diagrams go beside existing content, never on top (§7).
- **Write:** `beginTransaction(label)` → `{commit, rollback}` (one undo step per agent run), `insertElements(els, {appear: "agent" | "none", transaction})`, `updateElements`, `removeElements`, `select`.
- **Camera:** `scrollToContent(target, {fitToContent, animate, duration, avoidPanels})` and `panTo(...)` return Promises that resolve when the animation ends; `followCamera(getTarget)` returns `stop()`. Both honour `prefers-reduced-motion` (duration 0) and avoid the composer, tool dock and floating panels.
- **Tools/presence:** `setActiveTool`, `getActiveTool`, `setAgentCursor`, `setAgentBusy(busy, status)` (drives the "agent · drawing…" pill and an `aria-live` announcement).
- **Events:** `on("change" | "viewport" | "selection", cb)`.
- Implementation: `createCanvasHandle(api: SketchCanvasAPI, host)` in canvas-kit wraps the existing API. Transactions snapshot the scene once and push a single undo entry on commit. The "appear" animation uses a per-session set of ids (not the `ai_` prefix, not persisted data), so reloads do not replay it.
- Delivery: interface + `createMockCanvasHandle()` in milestone B1 (day 1) so A can code `animateInsert(handle, …)` immediately; real adapter in B6; React access through `<CanvasHandleProvider>` / `useCanvasHandle()`.
- Optional, same milestone: `git mv` `SketchCanvas.tsx` + `vector-renderer.ts` into `packages/canvas-kit` (no logic change), matching §5 "canvas-kit = canvas wrapper". I'll skip it if it conflicts with anything A or C is touching.

### 6. Token migration (B2)

1. `packages/ui/src/styles/tokens.css`: `:root` and `.dark` variables (§4 names) + `--hover`. `packages/ui/src/styles/theme.css`: the `@theme inline` block, keyframes, `.hatch`, `.dot-grid`, type scale. `packages/ui/src/tokens.ts`: the same values as typed constants (no React import) for canvas element colours and Agent A's `toCanvasElements(graph, theme)`. A Vitest test asserts `tokens.css` and `tokens.ts` agree.
2. `packages/ui/package.json` exports `./styles/*` and `./tokens`. `globals.css` becomes: `@import "tailwindcss"; @import "@outpost/ui/styles/tokens.css"; @import "@outpost/ui/styles/theme.css";` + the `@source` lines + app-only rules (`.ihd-canvas`, folder tones). If Tailwind's CSS resolver does not honour package `exports`, fall back to a relative `@import "../../../../packages/ui/src/styles/…"` (as the `@source` lines already do).
3. Codemod (one commit): shadcn `accent` → `hover`; `brand` → `accent`; `hairline`/`line` → `border`; `surface`/`panel` → `bg-panel`; `sunken`/`muted-bg` → `bg-muted`; `faint` → `ink-4`; `muted-foreground` → `ink-3`. Then delete the aliases.
4. Contrast fix: `ink-4` allowed only on `bg-panel`, `bg-subtle`, canvas; on `bg-app`/`bg-muted` use `ink-3`. Enforced by review + a small test over known pairs.
5. Hex guard: a Vitest test fails if `#rgb`/`#rrggbb` appears in `packages/ui/src/components/**`, `packages/canvas-kit/src/**` or `apps/web/src/**` outside `tokens.*`, canvas swatch palettes (moved into `tokens.ts`) and import/export code.
6. Verify: before/after screenshots of every workspace page and a board at 1440 px must differ by 0 % (values are unchanged).

### 7. Responsive (< 1024 px) and 390 px

- Already right: header wraps, view switch moves to its own row, doc panel stacks under the canvas, composer full width.
- **< 640 px:** tool dock becomes a **horizontal bar above the composer** (new `orientation="horizontal"` on `ToolDock`): Select, Pan, Box, Note, Arrow, Pen, Text, More. Zoom controls collapse to "Fit" + zoom % menu (top-right). Composer hides the model picker into a "…" menu and keeps one line. Top bar keeps back, title (wider), sync dot, Share; Export, star and history move into "…".
- **Split under 1024 px:** canvas 60 dvh, doc below it (unchanged behaviour); the switch still offers Canvas / Doc to see one full height.
- Dashboard: chips become one horizontally scrollable row; progress panel goes below recent boards (already).
- Onboarding: single column, option cards 2-up at 390 px, sticky footer buttons.
- Touch targets ≥ 44 px (dock already 44).

### 8. Accessibility

- Tool dock: `role="toolbar"` + `aria-orientation`, roving tabindex with arrow keys, `aria-pressed` per tool (exists), shortcuts in tooltips (exist).
- Canvas: `role="application"` with a label ("Board canvas. Press ? for shortcuts"), "Skip to doc" link, polite `aria-live` region announcing agent progress ("Outpost added 6 boxes").
- View switch: keep `aria-pressed` buttons; panels get `aria-label` from labels ("Notes", "Doc", "Spec").
- Onboarding: each step is a `<fieldset>` with a `<legend>`, radio-card semantics, focus moves to the step heading on change.
- Contrast fix (ink-4, §6.4); focus ring 2 px accent (exists); `prefers-reduced-motion` already collapses animations, and the handle uses duration 0.
- Smoke-test check with `@axe-core/playwright` (serious + critical only) on every screen.

### 9. Playwright plan

- Files: `apps/web/playwright.config.ts`, `apps/web/e2e/*.spec.ts`, script `test:e2e` (needs the Orchestrator's OK: see Requests).
- Server: `webServer` runs `next start -p 3500` after `pnpm --filter @outpost/web build` (`PORT` overridable). Never 3000 / 3100 / 3200 / 3300.
- Projects: `desktop` 1440×900 and `mobile` 390×844 (touch), Chromium only.
- Isolation: each test gets a fresh browser context, so a fresh device cookie and an empty workspace. Boards created by tests are trashed in `afterEach`. Uses the root `.env` database (open question 5).
- Smoke specs:
  1. `onboarding.spec`: first visit routes to `/welcome`; Study + Biology + College + English → dashboard shows "What are you learning today?" and `/krebs-cycle`; Skip path lands on the default headline.
  2. `dashboard.spec`: headline per mode (profile seeded through the mock); "Make a board" opens `/d/:id` with the prompt handed to the AI panel; recent board card shows; jargon guard on page text for non-tech modes.
  3. `board.spec`: top bar parts present; Canvas / Split / Doc hide and show panels; pick Box from the dock (click and key `R`), draw, wait for "synced", reload, box still there; doc kicker "NOTES · LINKED TO CANVAS" (study) vs "SPEC · …" (tech).
  4. `look.spec`: no element uses the Kalam font; no `--font-kalam` on `<html>`; body font is Inter Tight; canvas background is `--canvas-bg` with the dot grid.
  5. `a11y.spec`: axe on each screen; Tab reaches the tool dock and the view switch with a visible focus ring.
  6. `screens.spec` (tagged `@screens`, not part of the default run): screenshots of welcome (4 steps), dashboard (default, study, tech), board (canvas, split, doc), settings, at both widths, into `apps/web/e2e/screens/` (gitignored, attached to the PR).
- `canvas-kit` and `ui` get Vitest unit tests: handle adapter (transactions = one undo step, `findFreeSpace` no overlap, reduced-motion durations), labels (every key in every mode, jargon guard), token parity, hex guard.

### 10. File-by-file change list

| Path | Change |
|---|---|
| `packages/ui/src/styles/tokens.css`, `theme.css`, `src/tokens.ts` | New: tokens moved from globals.css (§6) |
| `packages/ui/src/labels/{index.ts,dictionary.en.ts,modes.ts}` | New: `LabelsProvider`, `useLabels`, `labelsFor`, per-mode label sets |
| `packages/ui/src/components/*` (shadcn: button, dropdown-menu, context-menu, command, …) | `accent` → `hover`; token codemod |
| `packages/ui/src/components/tool-dock.tsx` | `orientation` prop, `role="toolbar"`, roving focus |
| `packages/ui/src/components/composer.tsx` | Plain default copy; `commands` slot for quick-command chips; compact mode for < 640 px |
| `packages/ui/src/components/option-card.tsx`, `stepper.tsx` | New: onboarding radio cards and step progress |
| `packages/ui/package.json` | Exports `./styles/*`, `./tokens`, `./labels` |
| `packages/canvas-kit/src/handle.ts`, `handle.mock.ts`, `handle-adapter.ts`, `CanvasHandleProvider.tsx` | New: canvas handle (§5) |
| `packages/canvas-kit/src/collab/ShareDialog.tsx`, `CommentsOverlay.tsx` | Copy via `useLabels`, codemod |
| `packages/canvas-kit/package.json` | Exports `./handle`, `./handle.mock`, `./handle-provider` |
| `apps/web/src/app/globals.css` | Imports the package tokens; keeps app-only rules |
| `apps/web/src/app/layout.tsx` | Outpost metadata; drop Kalam; `LabelsProvider` |
| `apps/web/src/app/welcome/page.tsx` | New route |
| `apps/web/src/features/profile/{profile-client.ts,profile-client.mock.ts,useProfile.ts,mode.ts}` | New: typed profile access (mock until C's API), use-case → mode map, field → chips map |
| `apps/web/src/features/onboarding/*` | New: 4 step components |
| `apps/web/src/workspace/components/WorkspaceProvider.tsx` | Loads profile; first-run redirect to `/welcome` |
| `apps/web/src/workspace/components/WorkspaceDashboard.tsx` | Mode headline, chips, progress panel, copy |
| `apps/web/src/workspace/components/{WorkspaceLayout,Sidebar,primitives,DrawingCard,CollectionPages,CommandPalette}.tsx` | Outpost name, copy pass, Settings "You" section |
| `apps/web/src/workspace/editor/EditorShell.tsx` | View labels by mode, 390 px top bar, Outpost title |
| `apps/web/src/drawing/DrawingEditor.tsx` | Provide the canvas handle; aria-live; skip link |
| `apps/web/src/drawing/{LeftToolbar,SpecDocPanel,spec-doc,RightInspector,CanvasControls,SelectionBar,AssetsPopover}.tsx` | Labels, mode footer, horizontal dock, swatches from tokens, "Serif" |
| `apps/web/src/drawing/{SketchCanvas.tsx,vector-renderer.ts}` | Family 1 → Inter Tight; appear set instead of `ai_` prefix; defaults from tokens (optionally `git mv` to canvas-kit) |
| `apps/web/src/ai/{AIStudioPanel,AskSketchAIBar,AICommandPalette}.tsx` | Copy pass ("Make a diagram", "boxes", "Your AI key"); file renames to `AskBar` etc. are cosmetic and skipped |
| `apps/web/playwright.config.ts`, `apps/web/e2e/**` | New (needs OK) |

### 11. Milestones (in order; each one is its own commit set and keeps `pnpm check` green)

- **B1 Contracts + harness (day 1):** canvas-handle types + mock in canvas-kit (unblocks A); Playwright config; baseline screenshots of today's UI.
- **B2 Tokens:** move to `packages/ui`, codemod to one vocabulary, hex guard, contrast fix. Gate: 0 % pixel diff except the ink-4 fix.
- **B3 Labels + rename:** `useLabels`, mode resolution with the profile mock, Outpost name, copy pass on every screen, jargon guard test.
- **B4 Onboarding + Settings "You":** `/welcome`, first-run gate, mock storage.
- **B5 Dashboard by mode and field.**
- **B6 Board:** view switch/doc labels and footer by mode, composer quick commands, tool dock labels, no Kalam, canvas defaults, real canvas-handle adapter wired into `DrawingEditor`.
- **B7 Responsive + a11y:** < 640 px dock/top bar/composer, roving focus, aria-live, axe fixes.
- **B8 Smoke tests + screenshots,** swap the profile mock for C's API if it has landed, rebase on `main` after C and A merge (C → A → B).

### 12. Risks

| Risk | Mitigation |
|---|---|
| Token codemod touches ~40 files and can drop a style | One commit, pixel diff gate at 1440 and 390 px, done before any other UI change |
| Tailwind 4 `@import` of a workspace package's CSS | Relative-path fallback (same as today's `@source` lines) |
| Running `shadcn add` later reintroduces `bg-accent` as a hover | Rule written in CONTRACTS ("From Agent B" → tokens); the guard test also flags `focus:bg-accent` / `hover:bg-accent` in `packages/ui` |
| Inter Tight is wider than Kalam: old sticky text may overflow | Sticky auto-height on render; screenshot check on a sticky-heavy board |
| Profile/Board mode API from C is late | Typed mock behind `profile-client.ts`; swapping is one file |
| `DrawingEditor.tsx` (1.2k) and `SketchCanvas.tsx` (1.8k) are edited by several milestones | Only B edits them; small commits; the handle is an adapter, not a rewrite |
| Literal hex colours stored in elements look wrong in dark mode | Out of Wave 1 scope; note for A (canvas theme by token name is a Wave 2 topic) |
| E2E writes to the dev database | Fresh cookie per test + trash in `afterEach`; ask for a test DB |
| A and B both animate inserts and fight over the camera | Contract: A sequences, the handle only executes; `followCamera` returns `stop()` and one owner at a time |

### 13. Open questions (need the human)

1. **Team mode** doc footer: §4 says "Create tickets / Copy PR description", §3 says "Send to tasks" is the plain label. Proposal: tech words only in Tech mode; Team gets "Send to tasks" + "Copy summary".
2. **"Notes" vs "Doc"**: proposal "Notes" for study / teaching / research / personal, "Doc" for everyone else.
3. Buttons for features that do not exist yet ("Make flashcards", "Export PDF"): hide (proposal) or show disabled with "Coming soon"?
4. Drop the handwritten sticky font for **existing** boards too (proposal: yes, it is the last hand-drawn look)?
5. Test database for Playwright, or the dev DB with cleanup (proposal: a separate `DATABASE_URL` in `.env.test`, owned by C)?
6. A "Use technical words" switch in Settings, independent of mode (proposal: yes)?
7. Is onboarding skippable (proposal: yes, every step) and is the name question wanted?

## Agent C
_Written by Agent C before Wave 1._
