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

---

## Wave 1 plan review (Orchestrator rulings, 2026-12-05)

### ADR-011 · The canvas seam: A's port in core, B's handle implements it through an adapter
- **Decision:** `DiagramCanvasPort` (A's 7-method interface) lives in `@outpost/core/canvas-port`, which A owns. B's richer `CanvasHandle` stays in `@outpost/canvas-kit/handle`. B also ships `toDiagramPort(handle): DiagramCanvasPort` in canvas-kit, mapped as follows:
  - `upsertElements` → insert or update outside history
  - `commitElements` → one transaction, so one undo step
  - `scrollToContent` and `getViewport` pass straight through
  - `setAgentPresence` → `setAgentCursor` + `setAgentBusy`

  `animateInsert` takes the port. A unit-tests against a plain object implementing the port. B tests the adapter with `createMockCanvasHandle`.
- **Why:** `packages/core` and `packages/ai` must not depend on a React/UI package. A needs only a small surface, and B keeps a full handle for its own UI.
- **Alternatives:** `CanvasHandle` in core (it pulls UI concerns into core); A consumes `CanvasHandle` directly (`ai` would depend on `canvas-kit`).

### ADR-012 · The canvas theme type goes in core, its values in ui
- **Decision:** A defines the `CanvasTheme` type in `@outpost/core`. B's `@outpost/ui/tokens` exports a value that satisfies it. `toCanvasElements(graph, theme)` takes the theme as an argument, so `packages/ai` never imports `packages/ui`. A's built-in default theme mirrors the tokens, and B's token-sync test also checks it.

### ADR-013 · Profile, mode and context enums have one source: `@outpost/core`
- **Decision:** A adds `useCaseSchema`, `languageSchema`, `userProfileSchema`, `USE_CASE_TO_MODE`, `MeDTO`, upload and realtime-token schemas, and `BoardRole` (with COMMENTER) next to `boardModeSchema`, `userLevelSchema` and `agentContextSchema`. B's `useLabels()` and C's Prisma enums use exactly these values. `technicalWords` (B) and `displayName` are part of the profile. **A delivers these schemas first in Wave 1**, so B and C can stop mocking them.

### ADR-014 · Better Auth's Prisma adapter is built inside `packages/db` — VOID (ADR-019)
- **Decision:** `@outpost/db/auth` exports the configured Better Auth database adapter. `apps/web/src/lib/auth/server.ts` imports it. No `PrismaClient` import exists outside `packages/db`.

### ADR-015 · Who owns the shared files
- **Decision:**
  - `apps/web/package.json`: B and C may each add their own dependencies and scripts. C merges first and B rebases.
  - `.env.example`: C.
  - `apps/web/vitest.config.mts`: C (integration tests). B adds unit-test globs by request.
  - `apps/web/playwright.config.ts` and `apps/web/e2e/**`: B. C owns `apps/web/e2e/platform/**`.
  - Root scripts and `turbo.json` tasks (`db:seed`, `db:down`, `test:int`, `test:e2e`, env pass-through): the Orchestrator adds them on request.

### ADR-016 · Test databases and ports
- **Decision:**
  - Integration tests use `ihatedraw_test` (from `.env.test`). They refuse to run unless the database name ends in `_test`.
  - E2E uses a separate `ihatedraw_e2e` database. C provides the reset and seed script; B's config points at it. E2E never touches the dev database.
  - Ports:
    - 3000: the human's dev server
    - 3100/3300: Orchestrator verification
    - 3500: B's E2E
    - 3600 plus realtime on 1240: C
  - CI gets a Postgres service (C). E2E joins CI once that lands.

### ADR-017 · Small cross-agent items
- **Decision:**
  - The IndexedDB rename (`sketchai_*` → `outpost_*`, per user) is B's job. The cookie rename is C's.
  - The realtime client moves to `board:<id>` with an async token function. B makes the client change, C the server change.
  - A stops emitting Kalam (`fontFamily: 1`) and `roughness: 1` in the old `commands/executor.ts` and updates the warm defaults.
  - Agent-made elements carry `customData: { createdBy: "agent", agentRunId }` (A defines it; B uses it for the fade-in instead of the `ai_` id prefix).
  - Moving `AIStudioPanel` to the new engine API is on B's Wave 1 list, after A merges.
  - B may darken `--ink-4` to pass 4.5:1. This is a change to the §4 value, logged here.

### ADR-018 · Product copy defaults (the human may override)
- **Decision:**
  - Tech words (Spec, Create tickets, Copy PR description) appear only in Tech mode or with "Use technical words" switched on. Team mode says "Send to tasks" and "Copy summary".
  - The doc panel is "Notes" in Study, Teaching, Research and Personal modes, and "Doc" in the others.
  - Features that are not built yet are hidden, not shown disabled.
  - Sticky notes switch to Inter Tight on all boards, including existing ones.
  - Every onboarding step can be skipped. The name question is optional.
  - Process and cycle are separate kinds, 15 kinds in total.
  - The labelled diagram is a placeholder frame with numbered parts until vision lands in Wave 2.
  - The medical/legal caveat is a footer chip under the diagram.
  - The disabled OpenAI, Anthropic and custom providers are deleted in Wave 2.

### ADR-019 · 2026-12-05 · No sign-in
- **Decision (human):** Outpost has no sign-in. That means no accounts, no organizations, no invites and no claim flow. Identity stays the per-device cookie (renamed per ADR-008). Sharing works through share links, as it does today. §5's User keeps the profile fields, which belong to the device user. Organization, Membership and team plans are out of scope until the human reopens this. ADR-014 (the Better Auth adapter) is void.
- **Consequences:**
  - The Wave 1 "second device" check becomes "a board shared by link opens on a second device".
  - Realtime auth is owner-device or share token.
  - Agent C's Wave 1 plan is revised.
  - No Google OAuth or Resend accounts and no domain are needed for Wave 1.

### ADR-020 · 2026-12-05 · AI test fixtures are written by hand
- **Decision (human):** Agent A writes the cross-field fixtures by hand. There is no Gemini key and no recording step. The `< 8 s` target stays the goal: the live eval script is built but not run in Wave 1, and latency is unverified until a key is used.
