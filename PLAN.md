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
ihatedraw/                          (root package renamed "sketchdoc")
├─ apps/
│  ├─ web/                          Next.js app; src/ kept as is (ADR-004)
│  │  ├─ src/app, drawing, workspace, local, server, lib/{api-client,notifications}.ts
│  │  ├─ src/ai/                    UI only: AIStudioPanel, AskSketchAIBar, AICommandPalette,
│  │  │                             AICursorOverlay, key-store (Zustand), construction-prefs (Dexie I/O)
│  │  ├─ src/server/db.ts           `import "server-only"; export * from "@sketchdoc/db"` (ADR-006)
│  │  ├─ public/, components.json, next.config.ts, eslint.config.mjs, tsconfig.json, vitest.config.mts
│  └─ realtime/                     from server/collab-server.ts; runs with tsx; imports @sketchdoc/db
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
   - Root scripts become `turbo run <task>`. The root keeps `db:*` passthroughs (`pnpm --filter @sketchdoc/db …`).
   - `packages/config` holds the shared tsconfig: strict, `moduleResolution: bundler`, and the current compiler options.
2. **Move the web app.** `git mv src public components.json next.config.ts eslint.config.mjs tsconfig.json vitest.config.mts → apps/web/`. Dependencies are split from the root `package.json` into `apps/web/package.json`; versions are unchanged. `@/*` still resolves to `./src/*`.
3. **`packages/db`.**
   - `git mv prisma prisma.config.ts → packages/db/`.
   - The generator output changes to `packages/db/src/generated/prisma` (gitignored).
   - `src/index.ts` holds today's `db.ts` without `server-only`.
   - `apps/web/src/server/db.ts` becomes the guarded re-export, and the 7 `@/generated/prisma` imports become `@sketchdoc/db/client`.
   - The migrations folder moves byte-for-byte, so `_prisma_migrations` checksums still match and no new migration is created.
4. **`packages/core`.** `git mv` `drawing/canvas-types.ts` and `lib/contracts.ts`. Every `@/drawing/canvas-types` and `@/lib/contracts` import is rewritten by a codemod (`sed` over the import paths only).
5. **`packages/ai`.**
   - `git mv` every non-React file and `commands/` and `__tests__/`.
   - Pure types and constants are split out of `key-store.ts` and `construction-prefs.ts` into `packages/ai/src/config.ts`: `AIProviderId`, `GenerationQualityMode`, `AI_PROVIDERS`, the model constants, `resolveModelForQuality`, `isHigherLatencyModel`, `AIConstructionPreferences`, `DEFAULT_CONSTRUCTION_PREFS`, and `isReducedMotionActive`.
   - The web copies of `key-store.ts` and `construction-prefs.ts` keep `useBYOKStore` and `load/saveConstructionPrefs`, and re-export the rest, so their importers stay unchanged.
   - This is the only step that edits code beyond import paths.
6. **`packages/ui`.** `git mv components/ui` and `lib/utils.ts`. `globals.css` gains `@source "../../../../packages/ui/src"`, plus the same for `canvas-kit`, so Tailwind 4 still finds their classes. This needs a visual check (see Verification).
7. **`packages/canvas-kit`.** `git mv collab/*` and `drawing/bindings.ts`. The ai test that imports `bindings` gets `@sketchdoc/canvas-kit` as a devDependency.
8. **`apps/realtime`.** `git mv server/collab-server.ts → apps/realtime/src/server.ts` and import `@sketchdoc/db`. This fixes the startup crash (STATUS debt #1). Scripts: `dev` is `tsx watch src/server.ts`; `start` is `tsx src/server.ts`.
9. **Env (ADR-007).**
   - `next.config.ts` calls `loadEnvConfig` on the repo root and sets `transpilePackages: ["@sketchdoc/*" packages]`. The existing Tailwind turbopack rule stays.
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
- The SketchDoc rename of UI copy, cookie and IndexedDB keys (ADR-008).
- Restoring the deleted tests.
- R2, auth, and deployment of realtime.

## Agent A

_Wave 1 plan: the diagram engine (§7). Written 2026-12-05 on `agent/ai`. Status: **waiting for Orchestrator approval**._

### Goals
1. One pipeline for every field: `generateDiagram → layoutDiagram → toCanvasElements → animateInsert`, with a recipe for each of the 15 diagram kinds.
2. Field-aware prompts: mode, field, level and language go into every run.
3. Offline, deterministic tests for the 10 cross-field prompts, with geometry checks: no overlaps, nodes inside group bounds, bound edges, readable size.
4. Fast mode under 8 s for 10 nodes, measured live and separately from CI.
5. The model call goes through an injectable transport: browser BYOK fetch in Wave 1, the worker in Wave 2, with no API change.

### What exists today (and what happens to it)
`packages/ai` holds two pipelines:
- **"Spec v2"** (`diagram-model → schema.DiagramSpec → layout → render → diagram-session`). It runs the panel's "diagram" mode. It is tech-only: its node `type` enum is client/gateway/service…, and its prompt is about software.
- **"v1"** (`providers.streamStructuredDiagram → compiler / incremental-layout / streaming-session / construction-controller / elk-layout`). It runs the flowchart, mind map, illustration and edit modes, plus the NL `commands/`.

Spec v2 is the good base: ELK group layout with lane routing and label placement, bound arrows, skeleton-then-80 ms drawing, pause/skip/replay, and 9 geometry tests per fixture.

| Keep and generalise | Replace | Leave alone in Wave 1 (deleted in Wave 2, once B's panel and the commands move to the new API and ops) |
|---|---|---|
| `layout.ts` → `diagram/recipes/layered.ts` (adds a direction, role-based sizing and tree mode) · `render.ts` builders → `diagram/render.ts` · `diagram-session.ts` → the core of `animateInsert` · `geometry-check.ts`, `text-measure.ts` · `providers.ts` `fetchGeminiWithFallback` / `mapHttpError` → the Gemini transport · `clampText` and the repair rules · the 3 existing fixtures | `DiagramSpec`, `DIAGRAM_NODE_TYPES`, `DIAGRAM_RESPONSE_SCHEMA` → `@sketchdoc/core/diagram` · `DIAGRAM_SYSTEM_PROMPT` (tech-only) → the kind catalogue plus the context block · `diagram-model.ts` → `generateDiagram` with a transport | `compiler`, `elk-layout`, `incremental-layout`, `streaming-session`, `construction-controller`, `stream-protocol`, `graph-validator`, `commands/*`. Old exports stay importable, so `apps/web` keeps building until B migrates. |

### Design

**Schemas (in `packages/core`, Zod; see CONTRACTS → From Agent A)**
- `diagramKindSchema` has 15 kinds: `flowchart, process, cycle, mindMap, conceptMap, timeline, hierarchy, matrix, journey, labelled, causeEffect, argumentMap, architecture, er, sequence`. §7's "process / cycle" is split in two: a linear process (mitosis, RTI) and a closed loop (Krebs) need different layouts.
- `DIAGRAM_KIND_SPECS` is a per-kind registry. For each kind it lists the role list, the default role, the group policy (none / optional / required), the edge-label cap and the node range. The prompt, the repair step and the response schema are all generated from it, so there is one source.
- `diagramSchema` is the strict shape after repair:
  - top level: `{ kind, title, groups[0..6], nodes[3..20], edges, caveat?, axes? }`
  - node: `{ id, label ≤28 chars / 4 words, role, group?, note? ≤60, order?, date?, fields?[≤8] }`
  - edge: `{ from, to, label? ≤18, style: normal|dashed|bidirectional, order? }`
  - `date` is for timelines, `fields` for ER attributes, edge `order` for sequence messages, `axes` for a 2×2, and `caveat` for the medical/legal "check with a professional" note.
- `diagramModelOutputSchema` is the lenient shape the model may return: loose strings and no length limits. It is converted with `z.toJSONSchema` into Gemini's `responseJsonSchema`. When the user forces a kind, the role enum is narrowed to that kind's roles.
- `agentContextSchema` (`@sketchdoc/core/context`) is `{ mode, field?, level, language }`. The `mode` enum must match C's Prisma `Board.mode` (see Request). Wave 2 commands reuse it.

**Kinds → layout recipe → roles**

| Kind | Recipe | Roles (each kind also allows `question`) |
|---|---|---|
| architecture | layered RIGHT with group containers (today's layout.ts) | client, gateway, service, database, cache, queue, worker, external |
| flowchart | layered RIGHT, no groups needed; DOWN if there are more than 3 decisions | start, end, step, decision, io |
| er | layered RIGHT; cards list `fields`; every edge label is a cardinality | entity |
| hierarchy | layered DOWN tree; more than 4 leaves under one parent stack vertically (compact org-chart style) | root, unit, member |
| argumentMap | layered DOWN tree from the claim | claim, reason, objection, evidence, rebuttal |
| conceptMap | layered DOWN, general → specific; linking-phrase labels allowed on every edge | main, concept, example |
| process | a chain in reading order, wrapping into a snake past 5 per row; inputs/outputs as side cards | step, input, output, condition |
| cycle | steps on a circle ordered clockwise, the title in the centre, inputs/outputs as satellites outside their step | step, input, output, enzyme |
| mindMap | a two-sided tree: centre card, branches split left and right, colour by branch | centre, branch, idea, example |
| timeline | a horizontal axis, to scale when every `date` parses, otherwise evenly spaced; cards alternate above and below; groups become day/period bands | event, milestone, period |
| matrix | a fixed grid: SWOT and 2×2 as quadrants with titles (and axis labels from `axes`); pros/cons and comparisons as columns | strength, weakness, opportunity, threat, pro, con, criterion, item |
| journey | columns per stage (group), with rows by role | action, touchpoint, thought, pain, opportunity |
| causeEffect | fishbone: a spine to the effect on the right, categories (groups) as bones alternating top and bottom, causes along each bone | effect, cause, subcause |
| sequence | participant header cards in a row, dashed lifelines, messages top to bottom by `order`. Arrows bind to **activation-bar rects** on the lifelines, so they are real bound arrows | actor, system, service, database, external |
| labelled | an image placeholder frame (no vision in Wave 1), numbered pins, and a legend column of part cards | part |

- Recipes are pure functions: `(diagram, sizes) → DiagramGraph`. Each one returns nodes, groups, edges and **decorations**. Decorations are non-semantic lines and texts: the cycle centre, the timeline axis, fishbone bones, lifelines, quadrant titles.
- Each recipe also returns a **draw order**: clockwise for a cycle, left to right for a timeline, branch by branch for a mind map.
- Every recipe runs through the same post-pass. It removes overlaps against all boxes (nodes, labels, decorations), tidies polylines, keeps endpoints from merging, and normalises bounds.

**Role → card style** (§4 tokens, mirrored once in `DEFAULT_DIAGRAM_THEME`. Scene elements store literal colours, so the theme object is the only place hexes live.)

| Style | Fill / border | Used by |
|---|---|---|
| ink | white / ink | service, step, entity, concept, event, cause, part |
| neutral | white / border-strong | client, idea, member, action, touchpoint, example, item |
| accent | accent-soft / accent | database, centre, main, root, claim, milestone, opportunity |
| warm | #FFF6EC / #F6DDBF | decision, cache, condition, enzyme, effect, threat |
| positive | #E3F7EA / #17663A | strength, pro, reason, evidence, output |
| caution | #FFF1DE / #9A5B12 | weakness, con, objection, pain |
| muted (dashed) | #F1F2F5 / ink-4 | external, queue, worker, input, io, subcause |
| sticky | #FFFBD9 | question |

- Shapes: rounded card, radius 16, at least 160×52 and sized from measured text. Pills for start/end and timeline dates; a diamond only for a flowchart decision.
- Label 18 px, note 13 px, and a mono 11 px role tag always shown, so colour is never the only signal. Arrows bind to both cards. Group containers are #F4F5F7 with radius 16 and the name at top left.

**Repair and validation** (`repairDiagram`, pure, logs every fix it makes):
1. Extract the JSON and run the lenient parse.
2. Fix the kind: map aliases (swot→matrix, fishbone→causeEffect); if the kind is still unknown, default to flowchart.
3. Slugify and dedupe ids.
4. Map role synonyms for the kind; unknown roles become the kind's default.
5. Move nodes in unknown groups to "Other", drop empty groups, keep at most 6.
6. Clamp text by characters, so Devanagari counts correctly.
7. Drop edges to unknown nodes, self-edges and duplicates; merge A→B plus B→A into one bidirectional edge; enforce the per-kind label cap.
8. Apply kind fixes:
   - tree kinds: one root, with extra parents turned into dashed cross-links
   - cycle: build the ring from `order` if it is missing
   - SWOT: all 4 quadrant containers, even if empty
   - sequence: messages ordered
9. Run the strict `diagramSchema` parse. If it fails, retry once with the Zod issues appended. If the retry fails too, show a friendly error.

**Prompt (field-aware)**
- The system prompt is static, so it can be cached. It has: the role, a one-line kind catalogue (when experts in a field use each kind, plus its roles), the §7 rules (expert kind, field terms, short labels, at most 5 edge labels except concept/ER/sequence/argument, silent completeness check, no orphans), and the safety rules (a `question` card instead of a guess; `caveat` for medical/legal).
- The user turn starts with a context block:
  ```
  mode · field · level (with a style hint) · language (labels in that language; keep standard symbols like NADH, CO₂) · forced kind or "auto" · board summary ≤600 chars
  ```
- There are no few-shot examples, to save latency. The catalogue plus `responseJsonSchema` carry the structure.
- Fast mode: Flash, `thinkingLevel: low`, temperature 0.2. Detailed mode: Pro.

**Motion and camera** (`animateInsert`)
- `placeDiagram` translates the graph so it sits beside existing content (right of its bounds, never on top).
- Skeletons for every card appear at once, then **one** camera fit to the whole diagram area.
- Groups and decorations draw first, then cards in recipe draw order at 80 ms each, then edges at 40 ms each.
- The camera follows the current card only when it leaves the viewport at minimum zoom.
- At the end there is **one** `commitElements` call (one undo step), then `scrollToContent(all, { fitToContent: true, animate: true })`.
- Reduced motion or "instant" commits at once and fits.
- Pause, resume, skip and cancel come from today's session; replay uses `prepareReplay`.
- All canvas access goes through `DiagramCanvasPort` (core). The tests use a typed mock.

### File-by-file
- `packages/core/src/diagram.ts` (new): kinds, kind specs, limits, Diagram schemas.
- `packages/core/src/context.ts` (new): `boardModeSchema`, `userLevelSchema`, `agentContextSchema`.
- `packages/core/src/canvas-port.ts` (new): the `DiagramCanvasPort` interface.
- `packages/core/package.json`: add the 3 exports and the vitest script, plus `src/__tests__/diagram.test.ts`.
- `packages/ai/src/diagram/index.ts` (new public barrel `@sketchdoc/ai/diagram`, added to `exports`).
- Under `packages/ai/src/diagram/`:
  - `generate.ts`
  - `transport.ts` (Gemini and fixture transports)
  - `prompt.ts`
  - `repair.ts`
  - `layout.ts` (dispatch, post-pass, `placeDiagram`)
  - `recipes/{layered,process,cycle,radial-tree,timeline,matrix,journey,fishbone,sequence,labelled}.ts`
  - `styles.ts` (role → style, theme)
  - `render.ts`
  - `insert.ts` (on top of the existing session logic)
- `packages/ai/src/diagram/__tests__/`:
  - `fixtures/<case>.json` (model output) and `fixtures/<case>.expect.json` (accepted kinds, required terms, minimum node count)
  - `geometry.ts` (shared assertions)
  - `repair.test.ts`, `layout.test.ts`, `render.test.ts`, `insert.test.ts`, `generate.test.ts`
  - `canvas-port.mock.ts`
- `packages/ai/scripts/eval-live.ts`, run with `pnpm --filter @sketchdoc/ai eval:live`; it is not in CI.
- `packages/ai/scripts/dump-svg.ts` writes gitignored SVGs of every fixture for visual review.
- Old `schema.ts` / `layout.ts` / `render.ts` / `diagram-model.ts` are marked `@deprecated` and kept unchanged.

### Test plan
- **Fixtures (one per cross-field prompt):**

  | Case | Accepted kinds |
  |---|---|
  | URL shortener | architecture |
  | Krebs cycle | cycle |
  | mitosis | process |
  | bakery SWOT | matrix |
  | food-delivery journey | journey |
  | French Revolution causes | causeEffect, conceptMap |
  | photosynthesis mind map | mindMap |
  | RTI steps | process, flowchart |
  | Goa trip | timeline, journey |
  | Blog ER | er |

  Plus one Hindi variant (photosynthesis in Hindi) to exercise text measurement.
- **Recording:** `eval:live --record` captures real Gemini outputs. I review each against `expect.json`: correct terms, e.g. Krebs has the 8 intermediates plus NADH/FADH₂/CO₂/GTP, and SWOT has 4 quadrants. Factual fixes are hand-edited and noted in the fixture's `_provenance`. Until a key is available, the fixtures are hand-written to the same schema.
- **Offline geometry assertions** (every fixture, every kind):
  - no card/card, label/card, label/label or decoration/card overlap
  - every node inside its group container (kinds with containers)
  - every semantic arrow bound at both ends, with back-refs and endpoints on the border
  - no segment through a non-endpoint card
  - no merged endpoints
  - fonts ≥13 px, cards ≥160×52
  - "readable at 100%" proxy: bounds fit 1280×720 at zoom ≥0.6
  - draw order covers every element exactly once
- **Unit tests:**
  - repair: each rule, aliases, the cap, tree/cycle/SWOT fixes
  - prompt: the context block for each mode and language
  - generate: retry with the Zod error, abort, using the fixture transport
  - insert: skeleton → order → a single commit, pause/skip/cancel, camera calls, placement beside existing content, using a mock port and fake timers
- **Live `< 8 s`:** `eval:live` runs the 10 prompts 3× each in Fast mode. It reports p50/p90 for model, repair, layout, time to skeleton and time to final commit (the animation is simulated), plus the kind and term hit rates. The report goes into the Wave 1 hand-off.

### Milestones (in order; each ends green on `pnpm check`)
1. Core schemas, kind registry, context and port types, and `repairDiagram` with tests.
2. Transport, prompt and `generateDiagram`; then `eval:live` and recording of the 11 fixtures (or hand-written ones).
3. Recipes, most-used first:
   1. layered (architecture, er, flowchart, hierarchy, argument, concept)
   2. process and cycle
   3. matrix
   4. mind map
   5. timeline
   6. journey
   7. fishbone
   8. sequence
   9. labelled
   Each recipe lands with its fixture passing the geometry suite.
4. `toCanvasElements` with role styles and the theme; SVG dump for visual review.
5. `animateInsert` and `placeDiagram` against the mock port.
6. Live latency report, deprecation notes, final CONTRACTS, then hand-off to B for the panel migration.

### Risks
| Risk | Mitigation |
|---|---|
| 15 recipes is a lot of surface | Six kinds share the layered recipe. The rest are small, deterministic geometry. Recipes are ordered by the test set, so the last 2 (sequence, labelled) can slip without failing the Wave 1 gate. |
| `rerouteBoundArrows` in canvas-kit always re-routes as an orthogonal elbow, which breaks cycle/radial/fishbone arrows when a card moves | Request to B: respect `elbowed: false` (move the endpoints only). Until then those kinds still draw correctly and degrade to elbows on a move. |
| Gemini latency varies; preview model names change | Measure p50/p90; thinking low; smaller schema; model routing stays in `config.ts` |
| Gemini may reject `responseJsonSchema` from `z.toJSONSchema` (unsupported keywords) | Strip to the supported subset, with a test that snapshots the emitted schema; fall back to the hand-written OpenAPI `responseSchema` |
| Devanagari and other scripts measure wrong, so text overflows | Width measurement by script, plus the Hindi fixture |
| The model picks a reasonable but different kind | Accepted-kind sets per case; a forced `kind` option for the UI |
| Facts are wrong in science or civic content | A `question` card instead of a guess, the caveat, human-reviewed fixtures, and term hit rate in the eval |

### Open questions (Orchestrator / human)
1. **Gemini key for recording and latency runs.** May I use a key from a local env var (`GEMINI_API_KEY`, never committed) to record the fixtures and measure < 8 s? Without one, the fixtures are hand-written and the latency is unverified.
2. **What "< 8 s" measures.** I propose prompt → skeleton visible ≤ 6 s p50, and prompt → final commit ≤ 8 s p50, for 10 nodes in Fast mode.
3. Is it OK to split "process / cycle" into two kinds (15 in total)?
4. Labelled diagram in Wave 1 = a placeholder frame plus numbered parts, with no image or vision until Wave 2. OK?
5. Medical/legal caveat rendered as a small footer chip under the diagram. OK for product?
6. The non-Gemini browser providers (OpenAI, Anthropic, custom) are disabled in the UI today. I'd stop maintaining them now and delete them in Wave 2. OK?
7. The panel migration (`AIStudioPanel` → new API) is B's file. With merge order A → B, B switches it in Wave 1 after A lands. Please confirm this is on B's Wave 1 list.

## Agent B — Wave 1: New UI (§4), plain-language labels, onboarding, canvas handle

**Branch:** `agent/ui` (worktree `../outpost-ui`). **Status:** Wave 1 implemented 2026-12-05, not merged. `pnpm check` green; Playwright 27 passed / 1 skipped (desktop 1440 + mobile 390) on `ihatedraw_ui_e2e`. Open: AIStudioPanel → `@sketchdoc/ai/diagram` after agent/ai merges; mocks for C's `/api/me`, invite join and signed uploads swap in one file each.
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
2. **Mode drives labels, never features.** One `useLabels()` hook (in `@sketchdoc/ui/labels`) reads the board's mode and returns plain words by default, tech words only in Tech mode (§3 table). All user-visible copy goes through it, so Hindi (Wave 2) becomes a new dictionary, not a rewrite.
3. **Mode source, in order:** `board.mode` (once C adds it) → the user's profile `useCase` mapped to a mode → `"personal"` (plain words). Optional "Use technical words" switch in Settings overrides to tech labels for engineers in Team mode.
4. **Onboarding is a client-side gate**, not `proxy.ts` (C will likely own proxy for auth). `WorkspaceProvider` loads the profile; if it is not onboarded it routes to `/welcome`. Every step is skippable; Settings can change everything later.
5. **No URL or folder restructure in Wave 1.** The §5 `app/(app)/[workspace]` routes depend on C's orgs/workspaces; doing it now would collide with C's rebases. New code goes into `apps/web/src/features/{profile,onboarding,dashboard,board}`; old folders stay. The only new URL is `/welcome`.
6. **Canvas handle lives in `@sketchdoc/canvas-kit/handle`**: a thin adapter over today's `SketchCanvasAPI` (no SketchCanvas rewrite), plus a typed in-memory mock for A's tests. A owns timing (80 ms/node, skeletons); the handle owns primitives (insert with appear animation, transactions = one undo step, camera, tools). Interface in CONTRACTS.
7. **Handwriting goes.** Font family 1 (Kalam) renders as Inter Tight for old and new boards; Kalam stops loading; the inspector's "Sketch" option is renamed "Serif".

### 3. Naming and copy plan

Product name: **SketchDoc** everywhere visible (logo wordmark, `<title>`, aria-labels "SketchDoc home", AI palette, export file `generator` field stays as data). Persisted keys (`sketchai_uid`, `sketchai_local`, `sketchai_yjs_*`, the `sketchai:pending-prompt:` sessionStorage key) are **not** renamed (ADR-008, C's job).

| Concept | Default | Study / Teaching / Research / Personal | Tech | Where it shows |
|---|---|---|---|---|
| Doc beside the canvas | **Doc** | **Notes** | Spec | view switch, doc kicker "DOC · LINKED TO CANVAS", empty states, dashboard chips |
| Card | **Box** | Box | Node | tool dock, AI status ("Added 6 boxes"), doc section tags |
| Connector | **Arrow** | Arrow | Edge | tool dock ("Arrow", free arrow becomes "Line arrow"), AI status |
| Agent output | **Changes** | Changes | Ops | AI panel, undo toast |
| Export to tasks | **Checklist** / **Send to…** | Checklist | Tickets | doc footer |
| The AI | **SketchDoc** ("Ask SketchDoc…") | same | agent | composer placeholder; the `agent` pill and lime styling stay (§4) |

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

Board composer placeholder: "Ask SketchDoc to organise, explain or draw…" (tech: "Tell the agent what to change…"). Kicker on dashboard: "SAT 5 DEC · 1 BOARD CHANGED THIS WEEK" stays (mono, plain).

**Jargon guard:** a unit test renders every label set for non-tech modes and fails if any value matches `/\b(spec|node|edge|ops|ticket|PR|BYOK)\b/i`; a Playwright check does the same on the rendered dashboard and board text.

### 4. Screens and what changes

| Screen | Route | Changes |
|---|---|---|
| Onboarding (new) | `/welcome` | 4 steps on one route, progress hatch bar, Back / Skip / Continue. (1) **Use**: "What do you mostly use SketchDoc for?" 9 option cards + optional "What should we call you?". (2) **Field**: free text with suggestions filtered by use (Biology, Medicine, Computer science, Commerce, Law, Arts, …). (3) **Level**: School · College · Working (professional) · Teaching. (4) **Language**: English · हिन्दी · Hinglish · Other, with "SketchDoc answers in the language you write in". Finish → dashboard with that mode. |
| Dashboard | `/` | Mode headline with name, "Make a board" bar, field chips, progress panel by mode, status chips "doc · none/changed/synced" relabelled via `useLabels`, SketchDoc logo. |
| Board | `/d/[id]` | View switch Canvas · Split · Doc/Notes/Spec; doc kicker/footer by mode; tool dock labels + horizontal layout under 640 px; composer copy + quick commands ("Make a diagram", "Explain", "Organise"; they prefill the existing AI panel in Wave 1); no Kalam; canvas defaults from tokens; agent pill "drawing…" while busy. |
| Folder / Projects / Recent / Favorites / Trash | existing | Copy pass ("drawing" → "board" in user text, SketchDoc name), token codemod only. |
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
2. `packages/ui/package.json` exports `./styles/*` and `./tokens`. `globals.css` becomes: `@import "tailwindcss"; @import "@sketchdoc/ui/styles/tokens.css"; @import "@sketchdoc/ui/styles/theme.css";` + the `@source` lines + app-only rules (`.ihd-canvas`, folder tones). If Tailwind's CSS resolver does not honour package `exports`, fall back to a relative `@import "../../../../packages/ui/src/styles/…"` (as the `@source` lines already do).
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
- Canvas: `role="application"` with a label ("Board canvas. Press ? for shortcuts"), "Skip to doc" link, polite `aria-live` region announcing agent progress ("SketchDoc added 6 boxes").
- View switch: keep `aria-pressed` buttons; panels get `aria-label` from labels ("Notes", "Doc", "Spec").
- Onboarding: each step is a `<fieldset>` with a `<legend>`, radio-card semantics, focus moves to the step heading on change.
- Contrast fix (ink-4, §6.4); focus ring 2 px accent (exists); `prefers-reduced-motion` already collapses animations, and the handle uses duration 0.
- Smoke-test check with `@axe-core/playwright` (serious + critical only) on every screen.

### 9. Playwright plan

- Files: `apps/web/playwright.config.ts`, `apps/web/e2e/*.spec.ts`, script `test:e2e` (needs the Orchestrator's OK: see Requests).
- Server: `webServer` runs `next start -p 3500` after `pnpm --filter @sketchdoc/web build` (`PORT` overridable). Never 3000 / 3100 / 3200 / 3300.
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
| `apps/web/src/app/layout.tsx` | SketchDoc metadata; drop Kalam; `LabelsProvider` |
| `apps/web/src/app/welcome/page.tsx` | New route |
| `apps/web/src/features/profile/{profile-client.ts,profile-client.mock.ts,useProfile.ts,mode.ts}` | New: typed profile access (mock until C's API), use-case → mode map, field → chips map |
| `apps/web/src/features/onboarding/*` | New: 4 step components |
| `apps/web/src/workspace/components/WorkspaceProvider.tsx` | Loads profile; first-run redirect to `/welcome` |
| `apps/web/src/workspace/components/WorkspaceDashboard.tsx` | Mode headline, chips, progress panel, copy |
| `apps/web/src/workspace/components/{WorkspaceLayout,Sidebar,primitives,DrawingCard,CollectionPages,CommandPalette}.tsx` | SketchDoc name, copy pass, Settings "You" section |
| `apps/web/src/workspace/editor/EditorShell.tsx` | View labels by mode, 390 px top bar, SketchDoc title |
| `apps/web/src/drawing/DrawingEditor.tsx` | Provide the canvas handle; aria-live; skip link |
| `apps/web/src/drawing/{LeftToolbar,SpecDocPanel,spec-doc,RightInspector,CanvasControls,SelectionBar,AssetsPopover}.tsx` | Labels, mode footer, horizontal dock, swatches from tokens, "Serif" |
| `apps/web/src/drawing/{SketchCanvas.tsx,vector-renderer.ts}` | Family 1 → Inter Tight; appear set instead of `ai_` prefix; defaults from tokens (optionally `git mv` to canvas-kit) |
| `apps/web/src/ai/{AIStudioPanel,AskSketchAIBar,AICommandPalette}.tsx` | Copy pass ("Make a diagram", "boxes", "Your AI key"); file renames to `AskBar` etc. are cosmetic and skipped |
| `apps/web/playwright.config.ts`, `apps/web/e2e/**` | New (needs OK) |

### 11. Milestones (in order; each one is its own commit set and keeps `pnpm check` green)

- **B1 Contracts + harness (day 1):** canvas-handle types + mock in canvas-kit (unblocks A); Playwright config; baseline screenshots of today's UI.
- **B2 Tokens:** move to `packages/ui`, codemod to one vocabulary, hex guard, contrast fix. Gate: 0 % pixel diff except the ink-4 fix.
- **B3 Labels + rename:** `useLabels`, mode resolution with the profile mock, SketchDoc name, copy pass on every screen, jargon guard test.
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

**Wave 1 — Storage, profile, hosting (no sign-in, ADR-019).** Status: revised plan, waiting for review. Branch `agent/infra`. My ports: web 3600, realtime 1240.
**Done when** (§10): a board shared by link opens on a second device with the same content and images; migrations are reversible; the seed works.

### What the code tells us
- Identity has **one choke point**: every API call goes through `handler()` in `server/http.ts`, which reads `sketchai_uid` and upserts a `User`. Pages are client components that only call `/api/**`.
- **A second device cannot open a shared board today.** `GET /api/drawings/:id`, the scene save and the image routes all filter by `ownerId`. Only the Yjs room checks the share token, and the editor loads the board through REST first. So "opens on a second device" needs server-side **share grants**, and that is the core of this wave.
- The scene is saved over REST into `Drawing.sceneData`, with an optimistic `version`. Hocuspocus has no persistence. `CanvasState` stays in Wave 2 with `DocState`.
- Images go through the Next server, but Vercel caps a request body at 4.5 MB and `MAX_FILE_BYTES` is 25 MB. Signed direct uploads to R2 fix that.
- Realtime will run on `*.fly.dev` and the web app on `*.vercel.app` (there is no domain). The cookie is never sent cross-site, so realtime needs a token minted by the web app.

### Decisions
| # | Decision | Why |
|---|---|---|
| C-1 | **Cookie rename with a transparent upgrade.** The new cookie is `outpost_uid`, **HMAC-signed** (`<userId>.<sig>`, `COOKIE_SECRET`), HttpOnly, SameSite=Lax, 1 year. A valid legacy `sketchai_uid` → same user id, new cookie set, legacy cookie expired. The legacy read is removed in Wave 3. | Keeping the same user id means every board and B's per-user IndexedDB stay attached. Signing means a user id that shows up in a DTO, a log or a JWT can't be replayed as a credential. |
| C-2 | **Share grants.** Opening an invite link calls `POST /api/drawings/:id/join { shareToken }`, which records `ShareGrant(drawingId, userId, role, shareToken)`. From then on, every board route accepts **owner or valid grant**. A grant is valid only while the board is `SHARED` and `grant.shareToken === drawing.shareToken`, so rotating the link or making the board private revokes every grant at once. | Nothing has to thread the token through every URL (`<img src>` keeps working). It gives B a "Shared with me" list for free. Revocation needs no extra bookkeeping. |
| C-3 | **Link role.** `Drawing.shareRole` EDITOR (default, today's behaviour) \| COMMENTER \| VIEWER. COMMENTER is added to the role enum (ADR-013 `BoardRole`). | Cheap, and it makes realtime's read-only mode real (for example a teacher sharing a board view-only). B may expose it in the Share dialog when it suits them. |
| C-4 | **Drawing → Board rename: not in Wave 1.** At the start of Wave 2 the Prisma models get renamed code-only (`model Board { … @@map("Drawing") }`), before CanvasState/DocState are added. There is no SQL rename and no compatibility views, and `/api/drawings/**` stays. | Without auth, my Wave 1 barely touches the services, so a rename would be pure churn plus a deploy-window risk (old code querying a renamed table). With `@@map`, Wave 2 tables get `boardId` and a `Board` relation in code while the physical table names stay; table names are invisible to the other agents. The DTO names (`Drawing*` vs `Board*`) are A's call in core. |
| C-5 | **Profile values stored as `TEXT`, validated with A's core schemas** (ADR-013) at every write. There's a unit test that the seed and DTO values round-trip through `userProfileSchema`. | A may still adjust enum values in Wave 1. With text, that costs no migration and makes down-migrations trivial. The source of truth stays core's Zod. |
| C-6 | **Storage as planned:** `packages/storage`, `BlobStore` + `head`/`signPut`/`signGet`, `STORAGE_DRIVER=fs\|r2`, R2 private bucket (`@aws-sdk/client-s3` + presigner). An `Asset` table tracks the upload lifecycle (PENDING → READY). | §5 model; Wave 2's `Version(canvasAssetId, docAssetId)` reuses it. |
| C-7 | **Realtime auth: short-lived JWT** from `POST /api/realtime/token` (HS256, 10 min, `REALTIME_JWT_SECRET`), issued to the **owner device or a valid grant holder**. `onAuthenticate` checks it with no DB call; VIEWER/COMMENTER → read-only. | Needed because cookies don't reach `*.fly.dev`. One code path for the owner and for guests. |
| C-8 | **Hosting** (documented; no accounts created): Neon (region nearest India; the pooled URL at runtime, the direct URL for `migrate deploy`; Vercel preview branches) · Fly.io, one always-on machine in `bom` · Cloudflare R2. | The reasons are in the previous revision. Clerk, Better Auth, Resend, Google OAuth and the domain are all dropped (ADR-019). |
| C-9 | **Down-migrations:** a hand-written `down.sql` per migration, plus `pnpm db:down <name>` (runs it in a transaction and deletes the `_prisma_migrations` row). CI checks the round trip. | Prisma has no down-migrations. |

### Wave 1 schema (diff from today)
- **User** + `displayName?`, `useCase?`, `field?`, `level?`, `language?`, `liteMode` (false), `technicalWords` (false), `onboardedAt?`, `updatedAt`. (`name` and `workspaceName` are unchanged.)
- **Drawing** + `mode?`, `field?`, `language?`, `shareRole` (EDITOR), `thumbnailAssetId?` (FK Asset; replaces `thumbnailKey` in M4).
- **Folder** + `coverAssetId?` (replaces `coverKey` in M4). **DrawingFile** + `assetId` (replaces `storageKey`/`mimeType`/`size` in M4).
- **New `ShareGrant`**: PK `(drawingId, userId)`, `role`, `shareToken`, `createdAt`, `lastOpenedAt?`; index `(userId, lastOpenedAt)`; cascades from both sides.
- **New `Asset`**: `ownerId` (User), `drawingId?`, `folderId?`, `kind` BOARD_FILE \| THUMBNAIL \| COVER, `storageKey` unique, `mime`, `bytes`, `status` PENDING \| READY, `createdAt`.
- **Enum** `CollaboratorRole` + `COMMENTER`.
- **Not in Wave 1:** the Board rename (C-4), CanvasState, DocState, ElementLink, Thread, Decision, AgentRun, Usage, Version, Flashcard, Integration, TicketLink. Organization, Membership and Workspace are out of scope (ADR-019). `DrawingMember` (free-text emails) is left alone; it is meaningless without accounts, and its UI is B's to hide.

### Migrations (expand → switch → contract; the app works after each one)
| # | Migration | Up | Down |
|---|---|---|---|
| M1 | `device_profile_and_board_mode` | Profile columns on User; `mode`/`field`/`language` on Drawing | Drop the columns |
| M2 | `share_grants` | `ALTER TYPE … ADD VALUE 'COMMENTER'` (its own migration: Postgres won't use a new value in the same transaction); `shareRole`; `ShareGrant` | Drop the table and column; recreate the enum without COMMENTER (rows are remapped to VIEWER first) |
| M3 | `assets` | `Asset`; the `assetId`/`thumbnailAssetId`/`coverAssetId` columns; backfill one READY Asset per existing key (no blobs move) | Drop them (the legacy key columns are still there) |
| M4 | `drop_legacy_blob_columns` | Drop `thumbnailKey`, `coverKey`, and `DrawingFile.storageKey`/`mimeType`/`size`. Ships in a **later deploy** than the code that reads assets, so the old deployment never reads a dropped column | Re-add the columns, backfill them from Asset |

Code that ships with M1–M3 only adds things. Before running on real data I rehearse every backfill on a `pg_dump` copy of the dev database in a scratch database.

### Flows
- **Device:** `handler()` → `resolveDevice(req)`: a signed `outpost_uid` → user. Otherwise a legacy `sketchai_uid` → same id, upgraded. Otherwise a new id. `ensureUser()` is unchanged (the upsert is cached).
- **Onboarding** (B): `GET /api/me` → `MeDTO`; `PATCH /api/me/profile` (any field can be skipped; `onboarded: true` stamps `onboardedAt`). Board `mode`/`field`/`language` come through `PATCH /api/drawings/:id` and on create.
- **Share:** the owner makes the board SHARED (today's API) → the link is `/d/<id>?invite=<token>`. On device 2, B's editor calls `join` → a grant → `GET /api/drawings/:id` returns the scene plus `role`. Images come from the same file routes. A realtime token goes to the room. Editors save through the same `PUT …/scene` (the optimistic version and the existing conflict recovery apply). Activity is logged in the **owner's** feed.
- **Who can do what:** owner → everything. Grant EDITOR → read, scene save, file and thumbnail upload, comment. COMMENTER → read and comment. VIEWER → read. Rename, move, trash, delete, duplicate and share settings are owner-only. Trashed boards return 404 to grant holders.
- **Uploads:** `POST /api/uploads` → access, mime and size checks → a PENDING Asset → a signed PUT (5 min, Content-Type and Content-Length signed) → the browser PUTs to R2 → `POST /api/uploads/:assetId/complete` → `head()` check → READY → link. The proxied `PUT` routes stay for files under 4 MB until B switches.
- **Downloads:** `GET …/files/:fileId` and `…/thumbnail` keep their URLs and **302 to a signed GET** (`private, max-age=300`) after the owner/grant check. The fs driver signs URLs to the dev-only `/api/storage/local/[...key]`.
- **Realtime:** document name `board:<id>` (`drawing:` is accepted until Wave 2). `GET /health`; origin allow-list; `Dockerfile` + `fly.toml`; the deploy workflow runs on `main`.

### Env vars (documented in `.env.example` with a hosting runbook)
`DATABASE_URL`, `DIRECT_DATABASE_URL` · `COOKIE_SECRET` · `STORAGE_DRIVER`, `STORAGE_DIR`, `STORAGE_SIGNING_SECRET` · `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` · `REALTIME_JWT_SECRET` (web and realtime) · `COLLAB_PORT`/`PORT`, `REALTIME_ALLOWED_ORIGINS` (realtime) · `NEXT_PUBLIC_COLLAB_WS_URL`. Secrets come from `openssl rand -base64 32`.

### Test databases, CI and tests
- **Integration tests** (`*.int.test.ts`, run by `pnpm test:int`) use `ihatedraw_test` from the root `.env.test`, and refuse any DB whose name doesn't end in `_test`. A global setup runs `migrate reset --force`, tables are truncated before each file, files run serially (the services use interactive transactions), and the blob store is the fs driver in a temp dir. Route handlers are called directly with `new Request()` and a signed cookie from `testing/device.ts`.
- **Covered:** board and folder CRUD, save conflicts, trash and restore, duplicate with assets · cookie signing and the legacy upgrade · the grant matrix (owner / editor / commenter / viewer / rotated token / private / trashed) on every route · `/api/me` and profile validation · uploads (limits, a `complete` size mismatch → 400, expiry) · realtime `authenticate()` (valid, expired, wrong doc, viewer read-only) · migration round trip · seed.
- **E2E database** (ADR-016): `pnpm --filter @sketchdoc/db db:e2e:reset` reads `E2E_DATABASE_URL` (from `.env.e2e` at the root, or the env), refuses any name that doesn't end in `_e2e`, runs `migrate reset --force` and seeds. B's Playwright config calls it in `globalSetup`.
- **Done-when e2e** (`apps/web/e2e/platform/second-device.spec.ts`): two browser contexts = two devices. A draws and pastes an image, then shares. B opens the invite link → asserts the elements and that the image loads (through the redirect) → B edits → A sees it (realtime). Run against :3600 with realtime on :1240.
- **CI:** a `postgres:17` service (`ihatedraw_test` and `ihatedraw_e2e`), then `db:deploy`, then `pnpm check` and `pnpm test:int`. A `migrations` job: round trip, drift (`prisma migrate diff --exit-code` with a shadow DB), seed twice. `deploy-realtime.yml` (Fly, `FLY_API_TOKEN`), which can't run until the human creates the Fly app.

### Seed (`pnpm db:seed`, idempotent with fixed ids)
A device user "Demo" (profile: study, biology, college, en) with folders and 3 boards (Krebs cycle, bakery SWOT, URL shortener; `mode` set) and 1 image Asset. One board is SHARED with a known token and a second device user holding an EDITOR grant, so it's ready for a manual or e2e share check. A dev-only `GET /api/dev/as-seed-user` (404 in production) sets the signed cookie for the demo user, so a browser can open the seeded workspace.

### File-by-file
- `packages/db`: `prisma/schema.prisma`; M1–M4, each with `down.sql`; `prisma/seed.ts`; `prisma.config.ts` (seed, direct URL); `scripts/{db-down,migration-roundtrip,e2e-reset}.ts`; `src/repos/{profile,grants,assets}.ts`; `src/testing/*`; scripts in `package.json`.
- `packages/storage` (new): `src/{index,types,fs-store,r2-store,keys,signing}.ts`, `r2-cors.json`, `scripts/copy-fs-to-r2.ts`, tests.
- `apps/web/src/lib/auth/device.ts`: cookie sign/verify, `resolveDevice`, legacy upgrade.
- `apps/web/src/server/`: `http.ts` (uses `device.ts`); `services/access.ts` (`requireDrawingAccess`), with `drawings`/`collaboration` switched to it; `services/{profile,grants,assets}.ts`; `storage/blob-store.ts` → re-exports `@sketchdoc/storage`.
- `apps/web/src/app/api/`: `me`, `me/profile`, `drawings/[id]/join`, `uploads`, `uploads/[assetId]/complete`, `realtime/token`, `storage/local/[...key]`, `dev/as-seed-user`; edits to the file, thumbnail, cover, scene, drawing and workspace routes.
- `apps/realtime/`: `src/{server,auth}.ts`, `Dockerfile`, `fly.toml`, tests. `.github/workflows/{ci,deploy-realtime}.yml`. `.env.example`. `apps/web/vitest.config.mts` (integration project). `apps/web/e2e/platform/**`.

### Milestones (each ends green)
1. Test infra: CI Postgres, `db:down`, round-trip job, seed skeleton, `e2e-reset`.
2. Signed cookie and legacy upgrade.
3. M1 profile and board mode, `/api/me`, profile PATCH, board PATCH fields.
4. M2 grants, `join`, the access module on every route, "Shared with me".
5. `packages/storage`, M3 assets, signed uploads, download redirects.
6. Realtime JWT, token endpoint, Fly config and workflow.
7. Second-device e2e, final seed, env runbook.
8. M4 contract step (separate deploy).

PRs: (1–4), (5), (6–8).

### Risks
| Risk | Mitigation |
|---|---|
| Losing the device cookie (cleared browser) loses the workspace | That's ADR-019's trade-off, unchanged from today. Share links are the cross-device path. |
| Two editors saving full scenes over REST → frequent `VERSION_CONFLICT` | Yjs keeps their elements in sync and the existing conflict recovery merges. Wave 2's CanvasState makes the server authoritative. |
| A leaked invite link | Rotating it revokes every grant immediately (C-2). VIEWER links are available. |
| Bots creating device users | Unchanged from today. Cleanup of empty device users older than 30 days, plus rate limits, in Wave 4. |
| Backfill on the human's dev data | Rehearsed on a dump copy; `down.sql` tested in CI. |
| One Hocuspocus instance | Fine for Wave 1; the Redis extension later. |
| Signed URLs leak | 5-minute expiry, private bucket, an access check before every signature. |

### Human must do (only for deploying; nothing blocks local work)
1. **Neon:** a project (nearest region), the Vercel integration, the pooled and direct URLs in Vercel env; the Vercel function region to match.
2. **Cloudflare R2:** enable it; buckets `sketchdoc-prod` and `sketchdoc-preview`; a bucket-scoped Object Read & Write token; apply `r2-cors.json` (it allows the `*.vercel.app` origin and localhost).
3. **Fly.io:** `fly apps create sketchdoc-realtime` (region `bom`); `fly secrets set DATABASE_URL REALTIME_JWT_SECRET REALTIME_ALLOWED_ORIGINS`; a deploy token → GitHub secret `FLY_API_TOKEN`.
4. **Vercel env** (Production and Preview): the vars above; generate `COOKIE_SECRET`, `STORAGE_SIGNING_SECRET` and `REALTIME_JWT_SECRET`. `NEXT_PUBLIC_COLLAB_WS_URL=wss://sketchdoc-realtime.fly.dev`.
5. **Local:** create the `ihatedraw_test` and `ihatedraw_e2e` databases, plus a root `.env.e2e` with `E2E_DATABASE_URL`. Restart `next dev` on :3000 after each schema merge.
