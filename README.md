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

Requirements: Node 20+, `pnpm`, and PostgreSQL 14+.

```bash
pnpm install
cp .env.example .env               # configure DATABASE_URL and STORAGE_DIR
createdb ihatedraw
pnpm setup                         # apply migrations + generate Prisma client + copy static assets
pnpm db:seed                       # optional: seed an example workspace (only runs when empty)
pnpm dev                           # http://localhost:3000
```

| Variable       | Purpose                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- |
| `DATABASE_URL` | PostgreSQL connection string                                                                        |
| `STORAGE_DIR`  | Directory for image blobs and thumbnails (default `./storage`). Back it up together with the database. |

## Scripts

| Script                                                     | What it does                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------------- |
| `pnpm dev` / `build` / `start`                             | Next.js dev server, production build, and production start     |
| `pnpm typecheck` / `lint`                                  | `next typegen && tsc --noEmit` / ESLint                        |
| `pnpm test`                                                | Vitest: unit + PostgreSQL service integration tests            |
| `pnpm test:e2e`                                            | Playwright end-to-end suite against a production build         |
| `pnpm db:migrate`                                          | Create/apply a Prisma migration in development                 |
| `pnpm db:deploy` / `db:generate` / `db:studio` / `db:seed` | Prisma deployment and database helpers                         |

### Test Databases

- `pnpm test` reads `.env.test` (copy from `.env.example` and point `DATABASE_URL` at a test database such as `ihatedraw_test`). Tables are truncated between tests.
- `pnpm test:e2e` uses `ihatedraw_e2e`, or `E2E_DATABASE_URL` if set.

## Architecture

```
src/
├── app/                      Next.js App Router pages & REST API routes
│   ├── (workspace)/          /, /folders/[id], /projects, /recent, /favorites, /trash, /settings
│   ├── d/[drawingId]/        Full-screen drawing editor
│   └── api/                  REST route handlers → services
├── ai/                       AI diagramming & layout pipeline
│   ├── key-store.ts          Volatile in-memory BYOK store (never persisted)
│   ├── providers.ts          Google Gemini streaming & structured JSON client
│   ├── graph-validator.ts    Graph normalization & validation
│   ├── elk-layout.ts         Hierarchical ELK layout & orthogonal connector routing
│   ├── compiler.ts           Structured graph → canvas elements
│   ├── streaming-session.ts  Progressive construction & replay controller
│   └── AIStudioPanel.tsx     AI Create panel & playback controls
├── drawing/                  Canvas workspace & manual editing UI
│   ├── DrawingEditor.tsx     Autosave, undo/redo, snapshots, export, and tool state
│   ├── LeftToolbar.tsx       Tool rail (Select, Hand, Pen, Marker, Shapes, Text, Connector)
│   ├── RightInspector.tsx    Properties inspector & PenPropertiesSection
│   ├── save-queue.ts         Debounced, serialised, conflict-aware save queue
│   └── io.ts                 PNG / SVG / JSON export & scene import
├── local/                    Dexie IndexedDB persistence, snapshots & offline sync queue
├── server/                   Server-only Prisma + filesystem BlobStore services
├── workspace/                Zustand workspace store, folder tree, drag & drop, EditorShell
└── lib/                      Shared contracts (Zod), API client, and global notifications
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

- Single local user (`local-user` in `src/server/services/user.ts`) until multi-user authentication is wired.
- Trashed items remain until manually deleted or emptied from Trash.
- Deleted canvas image blobs are retained for the lifetime of the drawing to preserve reload undo history.
