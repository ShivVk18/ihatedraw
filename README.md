# ihatedraw

A calm, folder-based workspace for diagrams and sketches. Excalidraw powers the canvas; everything around it (dashboard, project spaces, explorer, editor shell) is its own product with its own design system.

- Folders as **project spaces**: colour, icon, description, optional cover image, pinning to Home, a fanned preview of the drawings inside
- Nested folders with drag & drop (onto folders, breadcrumbs, the root or **Trash**), context menus, inline rename (F2), and Move to…
- **Trash** with restore and Undo toasts; trashing a folder hides its whole subtree and restoring brings it back intact
- Dashboard with recently opened drawings, pinned projects, folders and an activity timeline; All projects, Recent (grouped by day), Favorites, Settings
- Command palette (⌘K) with a quick-create mode (N), Linear-style `G` then `H/P/R/F/T/S` navigation, collapsible sidebar rail (⌘\\), sort / filter / grid-or-list on folder pages
- Optimistic updates (rename, move, favorite, pin, appearance, trash) with automatic rollback on failure
- Every drawing is an independent document, using the **official** `@excalidraw/excalidraw` editor with every native tool
- Debounced autosave that can't lose data: one save in flight at a time, optimistic concurrency, and a conflict dialog when another tab saves first
- Images are stored as files on disk. Postgres holds only references to them, never the bytes.
- Recent drawings, recent activity, favorites, global search (⌘K), breadcrumbs, keyboard shortcuts
- Export to PNG, SVG, or `.excalidraw`. Import `.excalidraw`/`.json` files, or PNG/SVG files that have a scene embedded.
- Light/dark/system theme. The editor follows it, and thumbnails are inverted for dark mode.

## Stack

Next.js 16 (App Router, Turbopack) · React 19 · TypeScript (strict) · Tailwind CSS 4 · shadcn/ui (Radix) · Excalidraw 0.18 · PostgreSQL · Prisma 7 (pg driver adapter) · Zustand 5 · Zod 4 · Vitest · Playwright

## Setup

Requirements: Node 20+ (tested on 26), pnpm, and PostgreSQL 14+ (tested on 18).

```bash
pnpm install                       # also copies Excalidraw fonts into public/ (self-hosted, works offline)
cp .env.example .env               # set DATABASE_URL
createdb ihatedraw
pnpm setup                         # apply migrations + generate the Prisma client
pnpm db:seed                       # optional: example workspace (only runs on an empty workspace)
pnpm dev                           # http://localhost:3000
```

| Variable       | Purpose                                                            |
| -------------- | ------------------------------------------------------------------ |
| `DATABASE_URL` | PostgreSQL connection string                                       |
| `STORAGE_DIR`  | Directory for image blobs and thumbnails (default `./storage`). Back it up together with the database. |

## Scripts

| Script                     | What it does                                                  |
| -------------------------- | ------------------------------------------------------------- |
| `pnpm dev` / `build` / `start` | Next.js                                                    |
| `pnpm typecheck` / `lint`  | `tsc --noEmit` / ESLint                                        |
| `pnpm test`                | Vitest: service integration tests (real Postgres) + unit tests |
| `pnpm test:e2e`            | Playwright: production build against an isolated database      |
| `pnpm db:migrate`          | Create/apply a migration in development                        |
| `pnpm db:deploy` / `db:generate` / `db:studio` / `db:seed` | Prisma helpers                 |

### Test databases

- `pnpm test` uses `.env.test` (create it from `.env.example` and point it at a database such as `ihatedraw_test`). Tables are truncated between tests.
- `pnpm test:e2e` uses `ihatedraw_e2e`, or `E2E_DATABASE_URL` if set. It builds the app and serves it on port 3200. Create the database once with `createdb ihatedraw_e2e`, and install the browser with `npx playwright install chromium`.

## Architecture

```
src/
├── app/                      Routes only (thin)
│   ├── (workspace)/          /, /folders/[id], /projects, /recent, /favorites, /trash, /settings — share WorkspaceLayout
│   ├── d/[drawingId]/        Full-screen editor
│   └── api/                  REST route handlers → services
├── server/                   ── Storage layer (server-only)
│   ├── db.ts                 Prisma client (pg adapter)
│   ├── storage/blob-store.ts BlobStore interface + filesystem implementation
│   ├── services/             folders, drawings, trash, visibility, activity, user — validation & business rules
│   └── http.ts, errors.ts    Error → JSON mapping, body/param parsing
├── drawing/                  ── Drawing engine (no knowledge of folders/store)
│   ├── ExcalidrawCanvas.tsx  The only place <Excalidraw/> is rendered; curates its menu via the public API
│   ├── DrawingEditor.tsx     Owns autosave, files, thumbnails, export around ExcalidrawCanvas
│   ├── save-queue.ts         Debounced, serialised, conflict-aware save queue (framework-free)
│   ├── scene.ts              Live editor state ⇄ persisted SceneData
│   ├── files.ts              Image upload/download (one upload per file id)
│   └── io.ts                 Import/export/thumbnail via Excalidraw's own utilities
├── workspace/                ── Workspace engine (client)
│   ├── store.ts              Zustand: folders, drawing metadata, trash, settings (optimistic updates + rollback)
│   ├── ui-store.ts           Persisted prefs (expanded folders, sidebar rail, sort, view, details panel), dialogs
│   ├── tree.ts               Pure graph helpers: paths, move validation, search
│   ├── actions.ts            User actions with toasts/navigation (used by menus, shortcuts, palette)
│   ├── dnd.ts                Native HTML5 drag & drop (folders, root, breadcrumbs, Trash)
│   ├── components/           WorkspaceLayout, Sidebar, FolderTree, WorkspaceDashboard, FolderPage,
│   │                         FolderCard, DrawingCard, CollectionPages, CommandPalette, FolderAppearance…
│   └── editor/EditorShell.tsx Editor chrome (breadcrumbs, editable title, save state, share/export, focus mode)
└── lib/contracts.ts          Zod request schemas + DTO types shared by server and client
```

The workspace never touches Excalidraw internals. Excalidraw's own UI is aligned with the product only through its public CSS custom properties (scoped to `.ihd-canvas` in `globals.css`) and its public `MainMenu` component; the canvas keeps its native rendering.

### Design system

Tokens live in `src/app/globals.css`: warm "paper & clay" neutrals (`canvas` → `background` → `surface`, `sunken`, `hairline`, `faint`), a single terracotta `brand` accent, an 8-colour folder palette (`--folder-*`, consumed through the `.tone` helper), 4–16px radii and four elevation levels. Type is Inter for UI and Plus Jakarta Sans for display.

The workspace never touches Excalidraw internals. It renders `<DrawingEditor>` with a drawing DTO, and the editor reports changes back through `onStatusChange`/`onMetaChange` and an imperative handle (`flush`, `exportAs`, `forceOverwrite`).

### Data model

`User 1─* Folder (self-referencing parentId) 1─* Drawing 1─* DrawingFile`, plus an append-only `Activity` log. See `prisma/schema.prisma`.

- `Drawing.sceneData` stores Excalidraw elements plus a whitelist of app state: background, grid, viewport, and current tool styles. Deleted elements are dropped.
- `Drawing.version` is incremented on every scene save and used for optimistic concurrency.
- `DrawingFile` maps an Excalidraw `fileId` (a content hash) to a blob key. Thumbnails are blobs too. Their keys are versioned, so they can be cached as immutable.

### Saving and concurrency

1. Excalidraw's `onChange` fires constantly. A cheap fingerprint (sum of element versions plus the persisted app state) filters out changes that don't affect content, such as pointer moves, selection, and panning.
2. `SaveQueue` debounces for 800 ms and keeps **at most one request in flight**. Edits made during a save are merged into one follow-up save of the newest snapshot. Network failures retry with backoff (1s → 30s).
3. Images referenced by the scene are uploaded first, so a saved scene never points at a missing file.
4. The server runs `UPDATE … WHERE id = ? AND version = baseVersion`. A stale request gets `409 VERSION_CONFLICT` and is never applied. The editor then asks you to either *keep mine (overwrite)* or *discard mine and load the latest*.
5. Pending changes are flushed on ⌘S, when the tab is hidden, and when you leave the editor. Closing the tab with unsaved changes shows the browser's warning.

### Deleting

- Deleting a non-empty folder through the API requires `?recursive=true`, otherwise it returns `409 FOLDER_NOT_EMPTY`. The UI always shows a confirmation listing how many subfolders and drawings will go.
- The database cascades the delete to children. Blobs are removed after the commit: an orphaned blob is harmless, but a missing one is not.
- Folder moves and deletes take a per-user advisory lock, so two concurrent moves can't create a cycle.

## API

| Method & path                                  | Notes                                       |
| ---------------------------------------------- | ------------------------------------------- |
| `GET /api/workspace`                           | All folders + drawing metadata              |
| `GET /api/activity?limit=`                     | Recent activity                             |
| `POST /api/folders`                            | `{ name, parentId }`                        |
| `PATCH /api/folders/:id`                       | `{ name?, parentId?, description?, color?, icon?, isPinned? }`, rejects cycles |
| `DELETE /api/folders/:id?recursive=true`       | Permanent. Returns deleted folder & drawing ids |
| `POST /api/folders/:id/trash` · `/restore`     | Soft delete / restore (to the root if the parent is gone) |
| `GET / PUT / DELETE /api/folders/:id/cover`    | Cover image (PNG/JPEG/WebP/GIF, max 5 MB)   |
| `GET / DELETE /api/trash`                      | List trashed items / empty the trash        |
| `GET / PATCH /api/settings`                    | `{ workspaceName }`                         |
| `POST /api/drawings`                           | `{ title, folderId, sceneData?, imported? }`|
| `GET / PATCH / DELETE /api/drawings/:id`       | PATCH: `{ title?, folderId?, isFavorite? }`; DELETE is permanent |
| `POST /api/drawings/:id/trash` · `/restore`    | Soft delete / restore                       |
| `PUT /api/drawings/:id/scene`                  | `{ baseVersion, sceneData, force? }`, 409 on stale |
| `POST /api/drawings/:id/open`                  | Marks as recently opened                    |
| `POST /api/drawings/:id/duplicate`             | Copies the scene, files, and thumbnail      |
| `GET / PUT /api/drawings/:id/files/:fileId`    | Raw image bytes (allow-listed MIME types, max 25 MB) |
| `GET / PUT /api/drawings/:id/thumbnail`        | PNG                                         |

Errors always look like `{ "error": { "code", "message", "details?" } }`.

## Keyboard shortcuts

| Keys                | Action                                       |
| ------------------- | -------------------------------------------- |
| ⌘K / Ctrl K, /      | Search and commands (outside the editor; there, Excalidraw uses ⌘K for links) |
| N                   | Quick create (type a name, pick a folder)    |
| ⌥N / ⌥⇧N            | New drawing / new folder in the current folder |
| G then H/P/R/F/T/S  | Go to Home, All projects, Recent, Favorites, Trash, Settings |
| ⌘\\                | Collapse / expand the sidebar                |
| I                   | Folder details panel                         |
| ↑ ↓ ← → Home End    | Navigate and expand/collapse the explorer tree |
| Enter / F2 / Delete | Open / rename / move the focused item to the trash |
| S / P / M           | Star a drawing / pin a folder / Move to…     |
| ⌘S · ⌘⇧E · ⌘.       | Editor: save now · export menu · focus mode  |
| ?                   | Show shortcuts                               |

## Known limitations

- One workspace per user. The sidebar's workspace menu shows and renames it; switching between several workspaces needs a `Workspace` model that scopes folders, drawings and activity.
- Trashed items stay until you delete them or empty the trash (no automatic purge).
- Single local user and no authentication. All data belongs to `local-user`, and `src/server/services/user.ts` is where auth would plug in.
- Image blobs are kept for as long as their drawing exists. Images you delete from the canvas are not pruned, which keeps undo working after a reload.
- Library items in Excalidraw's Library panel are not persisted on the server.
# ihatedraw
