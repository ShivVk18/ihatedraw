# SketchAI

A calm, folder-based visual workspace and AI diagramming studio. SketchAI pairs a clean vector drawing canvas with streaming AI diagram generation, hierarchical layout, and a local-first project workspace.

## Features

- **AI Diagram Generation**: Generate structured diagrams from natural-language prompts using Google Gemini 3 (`gemini-3-flash-preview`, `gemini-3.1-flash-lite`) with volatile, in-memory BYOK key handling.
- **Fast & Detailed Modes**: Progressive streaming generation with live construction animation, pause/resume/skip controls, replay, generation undo, and automatic non-overlapping placement for multiple diagrams on one canvas.
- **Hierarchical Layout & Routing**: Automatic layer inference, compound group containers, text-measured node sizing, diamond boundary snapping, and orthogonal connector routing.
- **Manual Canvas & Pen Tools**: Selection, freehand Pen & Marker with visual stroke-width presets (`1, 2, 3, 4, 6, 8 px` + custom width), color swatches, opacity control, shapes, elbowed connectors, text, and zoom/fit navigation.
- **Project Workspace**: Nested folders as project spaces (color, icon, description, optional cover image, pinning to Home), drag & drop, inline rename (`F2`), Trash with restore & undo, Favorites, Recent, and Activity timeline.
- **Local-First Persistence & Conflict Safety**: Debounced serialised autosave (`SaveQueue`), Dexie IndexedDB offline cache & visual history snapshots, optimistic concurrency (`409 VERSION_CONFLICT` recovery), and global toast notifications.
- **Import, Export & Themes**: Export drawings to PNG, SVG, or JSON scene files; import saved scene/PNG/SVG files; light/dark/system themes.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript (strict) · Tailwind CSS 4 · shadcn/ui (Radix) · ELK (`elkjs`) · Dexie (IndexedDB) · PostgreSQL · Prisma 7 (`pg` driver adapter) · Zustand 5 · Zod 4 · Sonner · Vitest · Playwright

## Setup

Requirements: Node 20+, `pnpm` 11, and PostgreSQL 14+.

```bash
pnpm install
cp .env.example .env               # one .env at the repo root; set DATABASE_URL
createdb ihatedraw
pnpm setup                         # apply migrations + generate the Prisma client
pnpm dev                           # web on http://localhost:3000 + realtime on ws://localhost:1234
```

Tests: `pnpm test` (unit), `pnpm test:int` (needs the `ihatedraw_test` DB from `.env.test`), and Playwright E2E, which needs a root `.env.e2e` with `E2E_DATABASE_URL` pointing at a database whose name ends in `_e2e` (reset with `pnpm db:e2e:reset`).

| Variable                    | Purpose                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------- |
| `DATABASE_URL`              | PostgreSQL connection string                                                                |
| `STORAGE_DIR`               | Image blobs and thumbnails (default `./storage`, relative to the repo root). Back it up with the database. |
| `COLLAB_PORT`               | Realtime (Hocuspocus) server port (default `1234`)                                          |
| `NEXT_PUBLIC_COLLAB_WS_URL` | Realtime URL the browser connects to (default `ws://localhost:1234`)                        |

## Scripts

Run from the repo root. Tasks run through Turborepo across every package.

| Script                                        | What it does                                                         |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `pnpm dev`                                    | Web (Next.js) and realtime (Hocuspocus) dev servers together         |
| `pnpm build` / `start`                        | Production build of the web app / start it                           |
| `pnpm typecheck` / `lint` / `test`            | TypeScript, ESLint and Vitest in every package                       |
| `pnpm check`                                  | All three, as CI runs them                                           |
| `pnpm realtime:dev`                           | Realtime server only                                                 |
| `pnpm db:migrate`                             | Create/apply a Prisma migration in development                       |
| `pnpm db:deploy` / `db:generate` / `db:studio`| Prisma deployment and database helpers                               |

## Architecture

pnpm workspaces + Turborepo. Internal packages ship TypeScript source (no build step).
Apps import packages, never each other; only `packages/db` touches Prisma.

```
apps/
├── web/                      Next.js App Router app (Vercel; project root directory = apps/web)
│   └── src/
│       ├── app/              Pages: (workspace)/ dashboard & folders, d/[drawingId] board, api/ REST routes
│       ├── ai/               AI UI: Create panel, ask bar, command palette, key store (in-memory BYOK)
│       ├── drawing/          Board: native SVG canvas, toolbars, inspector, autosave queue, export/import, spec panel
│       ├── workspace/        Zustand workspace store, folder tree, drag & drop, EditorShell
│       ├── local/            Dexie IndexedDB offline cache, snapshots, sync queue
│       ├── server/           Server-only services, filesystem BlobStore, route helpers
│       └── lib/              API client, notifications
└── realtime/                 Hocuspocus (Yjs) WebSocket server; checks share access in Postgres
packages/
├── core/                     Shared types: canvas element model, Zod API contracts
├── ai/                       Gemini client, prompts, ELK layout & routing, compiler, step-by-step construction, NL edit commands
├── db/                       Prisma schema, migrations and client
├── ui/                       shadcn/ui + design-system components
├── canvas-kit/               Yjs collaboration room, live cursors, comments, share dialog, arrow bindings
└── config/                   Shared tsconfig and ESLint config
docs/                         OUTPOST.md (plan), STATUS.md, CONTRACTS.md, DECISIONS.md
```

## Keyboard Shortcuts

| Keys                | Action                                                       |
| ------------------- | ------------------------------------------------------------ |
| `⌘K` / `Ctrl+K`     | Command palette & global search                              |
| `N`                 | Quick create (type a name, pick a folder)                    |
| `⌥N` / `⌥⇧N`        | New drawing / new folder in the current folder               |
| `G` then `H/P/R/F/T/S` | Navigate to Home, All projects, Recent, Favorites, Trash, Settings |
| `⌘\`                | Collapse / expand the sidebar                                |
| `⌘S` · `⌘⇧E` · `⌘.` | Editor: save now · export menu · focus mode                  |
| `⌘J`                | Toggle AI Create panel                                       |
| `?`                 | Show keyboard shortcuts                                      |

## Known Limitations

- No accounts yet: each browser gets its own workspace through a per-device cookie (`apps/web/src/server/services/user.ts`).
- Trashed items remain until manually deleted or emptied from Trash.
- Deleted canvas image blobs are retained for the lifetime of the drawing to preserve reload undo history.
