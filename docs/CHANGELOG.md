# Changelog

All notable milestones in SketchAI's development are recorded here alongside their corresponding Git commits and verification results.

| Date | Commit | Description | Verification |
|---|---|---|---|
| 2026-12-02 | `a39ad5f` (baseline) | Audited existing `ihatedraw` codebase (Next.js 16, Excalidraw 0.18.1, Prisma 7, Postgres, Zustand). | `pnpm typecheck`, `pnpm lint`, `pnpm test` (5 files, 35 tests passed) |
| 2026-12-02 | `75d2a62` | Added `docs/REFERENCE.md` and `docs/CHANGELOG.md` documenting SketchAI product & technical architecture. | Docs verified |
| 2026-12-02 | `3617416` | Refined UI to SketchAI: left vertical toolbar, dotted canvas, zoom/minimap controls, layers panel, contextual selection bar, and visibility badge. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (35 tests passed) |
| 2026-12-02 | `63c9a3f` | Added Dexie IndexedDB local-first persistence, local snapshots, offline sync queue, and unit tests. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (6 files, 39 tests passed) |
| 2026-12-02 | `77c8521` | Implemented AI Studio with volatile BYOK (OpenAI, Gemini, Anthropic, Custom), structured diagram compiler, staged animations, and contextual actions. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (7 files, 43 tests passed) |
| 2026-12-02 | `522c88f` | Added Private/Shared room permissions, Prisma migration, Yjs + Hocuspocus CRDT sync, LiveCursors, ShareDialog, and collaboration server. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `6995c43` | Redesigned `LeftToolbar` (named grouped tools + shortcuts) and added contextual `RightInspector` (Style, AI, Layers). | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `e4f74e6` | Refined `AI Create` floating prompt and `SelectionBar` aesthetic (warm neutrals, restrained terracotta, removed decorative sparkles). | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `48ce11d` | Implemented docked Drafting Studio chrome, vermilion tokens (`#d44627`), `Canvas \| Board \| Slides` switcher, `AssetsPopover`, and compact/expanded `LeftToolbar`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `218aedf` | Upgraded `RightInspector` with Transform (`X/Y/W/H/°`), `Align & Distribute`, type-specific properties, and Canvas grid/snap settings. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `d36d141` | Upgraded contextual `SelectionBar` (`Edit`, `Duplicate`, `Arrange`, `Lock`, context-sensitive `AI Edit`, `Delete`) and added in-editor `⌘K` `AICommandPalette`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `72d9ad0` | Added `VisualHistoryDrawer` timeline and per-object `ReferenceAttachments`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `f2b014c` | Updated `docs/REFERENCE.md` for Drafting Studio layout and controls. | Docs verified |
| 2026-12-02 | `28fb3fa` | Implemented Visual Workbench tokens (`#f5f2eb` paper, `#262421` graphite, `#cf3f22` vermilion), crosshair grid, and docked bottom status bar. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `48b2b60` | Redesigned `LeftToolbar` into an icon-first visual instrument rail with `Marker` and `Connector` presets. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `a1500c1` | Added connector routing (`Straight`/`Elbowed`), start/end arrowheads, connection status, and text weight to `RightInspector`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `7766be4` | Added object-level `CommentsOverlay` wired to `/api/drawings/[drawingId]/comments`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `83e97e5` | Documented Visual Workbench redesign and recorded milestone commits. | Docs verified |
| 2026-12-02 | `8f54232` | Overhauled typography with Manrope (UI), Instrument Serif (editorial titles), IBM Plex Mono (technical metadata), and non-handwritten canvas defaults. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `9eab31b` | Applied Swiss Editorial Workbench tokens (`#F8F6F2` paper, `#2B2A28` graphite, `#C94832` vermilion), `Geist Mono`, and created `docs/ARCHITECTURE.md`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `327751b` | Refined top header, compact icon-first left instrument rail, and bottom-left zoom pill + bottom-right minimap. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `8e7da6e` | Rebuilt `RightInspector` with collapsible sections, hex inputs, radius slider, text stepper, and contextual `SelectionBar`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `70307bc` | Added bottom `Ask SketchAI… ⌘K` command bar with quick action chips. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
| 2026-12-02 | `f1c032f` | Recorded AI Cursor Construction commit `e802bb2` in changelog. | Docs verified |
| 2026-12-02 | `e3caa92` | Added structured NDJSON streaming protocol (`stream-protocol.ts`) and SSE provider adapters (`streamStructuredDiagram`). | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `c98374d` | Added `IncrementalLayoutCoordinator` and `StreamingConstructionSession` with collision avoidance and pause buffering. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `7523176` | Wired real-time SSE streaming into `AIStudioPanel` with partial-failure preservation and recovery. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `3655041` | Added `tests/ai/streaming.test.ts` and updated `docs/REFERENCE.md`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (10 files, 55 tests passed) |
| 2026-12-02 | `04ce7ac` | Added `GenerationMetricsTracker` (`src/ai/perf-metrics.ts`) for AI generation latency instrumentation. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `5eeec6b` | Added `Fast` (default) and `Detailed` generation modes with compact first-token NDJSON prompt optimization. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `cc237e8` | Added adaptive queue-depth animation scaling, `Fast`/`Detailed` UI toggle, and live timing summary in `AIStudioPanel`. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `1e5489b` | Added `tests/ai/perf.test.ts` and updated `docs/REFERENCE.md`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (11 files, 58 tests passed) |
| 2026-12-02 | `e4204ea` | Switched Gemini defaults to live `gemini-3-flash-preview` / `gemini-3.1-flash-lite` and auto-scrolled newly streamed nodes into view. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (11 files, 58 tests passed) |
| 2026-12-02 | `5a3d25d` | Added `elkjs` orthogonal graph router (`elk-layout.ts`) and geometry validator (`geometry-check.ts`). | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `a59a88d` | Replaced center-to-center connectors with boundary-attached orthogonal routes and ELK layered final reconciliation. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (11 files, 58 tests passed) |
| 2026-12-02 | `c5981d8` | Added 7-topology geometry & routing validation suite (`tests/ai/routing.test.ts`) and updated `docs/REFERENCE.md`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (12 files, 66 tests passed) |
| 2026-12-02 | `c65339b` | Added typed allowlisted `CanvasCommand` schema, contextual target resolver, and deterministic local parser. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `ad39328` | Added `CanvasCommandExecutor`, compact metadata LLM command planner, and `Y.UndoManager` in `YjsCollabRoom`. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `d269c82` | Wired natural language command bar, `AICommandPalette` direct commands, voice input, and `captureUpdate` streaming/commit separation. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `ee302e0` | Added `tests/ai/commands.test.ts` (9 tests) and updated `docs/REFERENCE.md` and `docs/CHANGELOG.md`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (13 files, 75 tests passed) |
| 2026-12-02 | `591759e` | Separated semantic `aiNodeSchema` from layout coordinates, added `graph-validator.ts` and cached `text-measure.ts`. | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `972a720` | Upgraded `elk-layout.ts` (layer partitioning, compound groups, edge labels) and `geometry-check.ts` (label, overflow, path checks). | `pnpm typecheck`, `pnpm lint` |
| 2026-12-02 | `73f619c` | Wired measured node sizing, group container rendering, and edge-label reconciliation into `compiler.ts`, `incremental-layout.ts`, and `streaming-session.ts`. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (13 files, 75 tests passed) |
| 2026-12-02 | `89f0b7f` | Added 7-fixture visual & geometry regression suite (`tests/ai/pipeline-regression.test.ts`) with SVG snapshots and updated docs. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (14 files, 86 tests passed) |
| 2026-12-02 | `3f6a3e0` | Slowed AI cursor construction to deliberate collaborator pacing (`700–1100ms` move, `700–1000ms` outline, `350–500ms` text, `600–900ms` connector), added polyline tracing, subtle pointer trail, and adaptive queue catch-up. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (14 files, 88 tests passed) |
| 2026-12-02 | `cdf6372` | Added post-ELK `allocateConnectorLanesAndPorts`, collinear/stacked-arrowhead checks, and single-source-of-truth `ConnectorConstructionPath` (`900–1400ms` progressive orthogonal draw synced with cursor tip). | `pnpm typecheck`, `pnpm lint`, `pnpm test` (15 files, 96 tests passed) |
| 2026-12-02 | `f6beec7` | Applied intentional semantic palette (`design-tokens.ts`), enforced Phase A/B/C construction (no provisional connectors), wired `fitToViewport` + `IMMEDIATELY` commit on completion, and verified Authentication Flowchart benchmark. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (15 files, 97 tests passed) |
| 2026-12-02 | `27e25aa` | Added `diagram-placement.ts` (`createDiagramId`, `findAvailableDiagramOrigin`) for multi-diagram canvas isolation, stripped creation-mode context contamination, and added exact diamond rhombus boundary snapping & path simplification. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (15 files, 98 tests passed) |
| 2026-12-02 | `7a3fb9f` | Fixed `AIStudioPanel` height (`max-h-[calc(100vh-5.5rem)]`), internal vertical scrolling (`overflow-y-auto overflow-x-hidden`), fixed textarea sizing (`[field-sizing:fixed]`), and pinned header, mode/quality controls, and Generate footer. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (15 files, 98 tests passed) |
| 2026-12-02 | `7e3cd69` | Fixed faded diagram bug by setting group containers to `backgroundColor: "transparent"` and placing them behind nodes in Excalidraw z-order, enforced `opacity: 100` on completion, and enabled ELK layer partitioning inside compound groups. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (15 files, 98 tests passed) |
| 2026-12-02 | Auth Routing P0 | Added `fixedPoint` boundary port bindings on Excalidraw arrows, refined layer inference (`User` -> `Login Page` -> `Auth Service` -> `Validate Credentials` -> `Dashboard`/`Error`), and verified layerless Authentication Flowchart geometry. | `pnpm typecheck`, `pnpm lint`, `pnpm test` (15 files, 98 tests passed) |
