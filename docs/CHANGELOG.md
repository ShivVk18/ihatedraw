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
| 2026-12-02 | Typographic Overhaul | Replaced Inter/Jakarta & handwritten canvas defaults with Manrope (UI), Instrument Serif (editorial titles), IBM Plex Mono (technical metadata), centralized type scale tokens, and non-handwritten canvas font defaults (`Helvetica`/`Nunito`/`Cascadia`). | `pnpm typecheck`, `pnpm lint`, `pnpm test` (8 files, 46 tests passed) |
