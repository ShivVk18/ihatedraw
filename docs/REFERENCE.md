# SketchAI — Architecture & Product Reference

> **Single source of truth** for SketchAI's product vision, UX patterns, system architecture, data flows, technical decisions, and implementation status.

---

## A. Product Overview

### Product Vision
SketchAI is an infinite, AI-native, collaborative visual workspace where users create drawings, diagrams, flowcharts, and mindmaps, generate and edit structured visual content using Bring-Your-Own-Key (BYOK) AI, and collaborate in real time or work privately local-first.

### Target Experience
- **Canvas-first**: The infinite canvas is the primary surface. Navigation, toolbars, and AI panels stay quiet, compact, and unobtrusive.
- **Warm & tactile aesthetic**: "Paper & clay" neutral palette (`#faf9f7` background, `#f4f2ee` canvas, `#c4532d` terracotta accent), hairline borders, restrained shadows, and subtle dotted canvas texture.
- **Editable AI**: AI-generated diagrams, flowcharts, mindmaps, and illustrations are never flattened bitmaps—they are structured, validated vector nodes, shapes, text, and connectors that users can move, resize, restyle, and undo like any hand-drawn element.
- **Local-first & privacy-respecting**: Private documents persist locally in IndexedDB (via Dexie) with optional cloud sync. User AI API keys (BYOK) stay volatile in browser memory and are never persisted to shared documents, localStorage, or server databases.

### Core Features
1. **Workspace & Organization**: Project folders (colors, icons, covers, pinning), nested folder tree, drag-and-drop, favorites, recent timeline, activity feed, trash/restore, and `⌘K` command palette.
2. **Infinite Canvas**: Smooth pan/zoom, dotted background, left vertical toolbar (Select, Hand/Pan, Pen, Rectangle, Circle, Diamond, Arrow/Connector, Text, Image, AI Create, Layers), contextual floating actions, minimap, and zoom controls.
3. **AI Studio (BYOK)**: OpenAI, Google Gemini, Anthropic, and custom OpenAI-compatible endpoints; Text-to-Diagram, Text-to-Mindmap, Text-to-Flowchart, Text-to-Illustration, plus contextual Edit, Expand, Restyle, and Explain on selected objects.
4. **Collaboration**: Private (default) vs. Shared rooms, invite links, server-enforced `Viewer` / `Editor` / `Owner` permissions, Yjs CRDT synchronization, Hocuspocus WebSocket server, live cursors/awareness, comments, and offline reconnection.
5. **Export & Import**: PNG, SVG, and `.excalidraw` JSON export; `.excalidraw`/`.json` and embedded PNG/SVG scene import.

### Scope & Non-Goals
- **In Scope**: Infinite 2D vector canvas, structured AI diagramming, BYOK provider abstraction, local-first IndexedDB persistence, Yjs CRDT real-time collaboration, PostgreSQL metadata & permissions.
- **Non-Goals**: Server-hosted AI inference billed by SketchAI, storing user AI keys on the server, 3D modeling, or non-vector raster photo editing.

---

## B. UI & UX Reference

### Application Layout (*Drafting Studio*)
1. **Top Navigation Bar (`h-11`)**:
   - SketchAI LogoMark, Workspace Breadcrumb, inline-editable Document Title, Favorite toggle.
   - Center mode switcher: `Canvas | Board | Slides`.
   - Right controls: Save status, `Private` / `Shared` badge, Collaborator Avatars, Visual History (`Clock`), `Share`, `Export`, `More`.
2. **Docked Left Tool Rail (Compact `48px` ↔ Expanded `172px`)**:
   - Organized into 4 groups with hairline dividers and subtle shortcut hints:
     - **Navigate**: `Select` (`V`), `Hand` (`H`)
     - **Create**: `Draw` (`P`), `Shapes` (`R`/`O`/`D`/`L` submenu), `Connector` (`A`), `Text` (`T`), `Image` (`9`)
     - **Intelligence**: `AI Create` (`⌘J`, opens compact floating prompt)
     - **Organize**: `Layers`, `Assets` (reusable diagram primitives)
3. **Docked Right Contextual Inspector (`264px`)**:
   - Collapses when idle unless `Layers` is opened (shows **Canvas Settings**: paper grid `Dots / Lines / None`, snap-to-grid).
   - When objects are selected, shows **Properties | Layers | AI**:
     - **Properties**: Numeric `X, Y, W, H, Rotation`, `Align & Distribute`, type-specific controls (Fill/Stroke/Width/Style/Corners for shapes; Font/Size/Line height/Align for text; Crop/Scale reset for images; Arrowhead for connectors), Opacity, Layer Order, and **Reference Attachments**.
     - **AI**: Contextual `Edit`, `Expand`, `Restyle`, `Explain`.
4. **Center Infinite Canvas & AI Entry Points**:
   - Warm drafting paper (`#f6f4ef`) with vermilion (`#d44627`) accent and configurable grid.
   - Contextual `SelectionBar` (`Edit`, `Duplicate`, `Arrange`, `Lock`, context-sensitive `AI Edit`, `Delete`).
   - In-editor `⌘K` `AICommandPalette` (Diagram, Mindmap, Illustration, Explain/Expand/Simplify selection, Flowchart, Turn canvas into slides).
   - `VisualHistoryDrawer` for local checkpoint snapshots and restore.

### Private vs. Shared Document Experience
- **Private**: Local-first IndexedDB + optional cloud sync to `local-user` / authenticated owner. Badge reads `Private`. No WebSocket connection opened.
- **Shared**: Badge reads `Shared`. Displays active collaborator avatars, live cursors with names, Share modal for link/role management (`Viewer`, `Editor`, `Owner`), and Yjs CRDT sync status. Viewers see a read-only canvas.

### Responsive Behavior
- Desktop (`>= 768px`): Full top bar, left vertical toolbar, floating AI Studio popover.
- Mobile / Narrow (`< 768px`): Compact top bar (condensed breadcrumbs & actions), collapsible left toolbar, full-width bottom/floating sheet for AI Studio.

---

## C. User Flows

### 1. First-Time User Onboarding
1. User opens SketchAI (`/`).
2. `WorkspaceProvider` loads workspace snapshot (folders, drawings, settings) from API/IndexedDB.
3. Empty or seeded workspace displays quick-start actions (`New Drawing`, `New Folder`).

### 2. Creating a Private Drawing
1. User clicks `New Drawing` (or presses `N` / `⌥N`).
2. Document is created with `visibility: "PRIVATE"`, stored in IndexedDB and synced to Postgres.
3. User is navigated to `/d/[drawingId]`.

### 3. Saving and Reopening Drawings
1. Canvas edits trigger `onChange`; `sceneFingerprint` filters out pointer/selection noise.
2. Changes write immediately to IndexedDB (local-first) and debounce (`800ms`) into `SaveQueue` for cloud sync.
3. Reopening `/d/[drawingId]` loads immediately from IndexedDB if available and reconciles with server version.

### 4. Configuring BYOK
1. User opens **AI Studio** → **API Keys & Providers** (or Workspace Settings).
2. User selects provider (`OpenAI`, `Google Gemini`, `Anthropic`, or `Custom Endpoint`), picks model, and enters API key.
3. Key is stored **only in volatile memory** (Zustand in-memory store, cleared on tab close) and never written to `localStorage`, IndexedDB, `sceneData`, or server APIs.

### 5. Generating an AI Diagram
```mermaid
sequenceDiagram
    actor User
    participant UI as AI Studio Panel
    participant Provider as AI Provider (BYOK)
    participant Validator as Zod Schema + Layout
    participant Canvas as Common Scene Adapter

    User->>UI: Enter prompt & select mode (Diagram/Flowchart/Mindmap)
    UI->>UI: Stage 1: Understanding prompt
    UI->>Provider: Send structured JSON prompt (direct BYOK request)
    UI->>UI: Stage 2: Structuring diagram
    Provider-->>UI: Structured JSON (nodes, edges, styles)
    UI->>Validator: Validate schema & compute layout positions
    UI->>UI: Stage 3: Calculating layout
    Validator-->>Canvas: Validated SketchDocumentPatch
    UI->>Canvas: Stage 4-6: Animate nodes, connectors, labels
    Canvas-->>User: Stage 7: Finalizing (editable elements on canvas)
```
- User can **Cancel**, **Undo** (single Excalidraw undo step), **Regenerate**, or **Retry** on error.

### 6. Editing an AI-Generated Diagram
1. User selects any AI-generated node, connector, or group on the canvas.
2. User can drag, resize, edit text, or recolor manually, **or** click contextual **AI Actions** (`Edit`, `Expand`, `Restyle`, `Explain`).

### 7–11. Sharing, Rooms, Invites, & Simultaneous Editing
```mermaid
flowchart LR
    Owner[Owner: Private Drawing] -->|Click Share -> Enable Room| API[POST /api/drawings/:id/share]
    API -->|Set visibility=SHARED, create invite token| DB[(PostgreSQL)]
    Owner -->|Copy Invite Link / Set Role| Collaborator[Collaborator]
    Collaborator -->|Open /d/:id?invite=...| Auth[Server Permission Check]
    Auth -->|Viewer or Editor| WS[Hocuspocus WebSocket]
    WS <-->|Yjs CRDT + Awareness| CanvasA[Owner Canvas]
    WS <-->|Yjs CRDT + Awareness| CanvasB[Collaborator Canvas]
```

### 12. Offline Mode & Reconnection
1. When offline, edits continue writing to IndexedDB (and Yjs local doc for shared rooms).
2. Top bar shows `Offline` indicator.
3. On reconnect, `SaveQueue` / Yjs WebSocket automatically flushes queued deltas and reconciles.

### 13. Exporting a Document
1. User opens `Export` menu (`⌘⇧E`) and chooses `PNG`, `SVG`, or `.excalidraw` JSON.
2. `io.ts` renders via Excalidraw's export utilities and triggers browser download.

---

## D. System Architecture

```mermaid
flowchart TB
    subgraph Client["Next.js Client (Browser)"]
        UI[Workspace & EditorShell UI]
        Toolbar[Left Vertical Toolbar & AI Studio]
        Canvas[ExcalidrawCanvas + Scene Adapter]
        IDB[(IndexedDB / Dexie)]
        YDoc[Yjs Y.Doc + Awareness]
        BYOK[Volatile BYOK Key Store]
    end

    subgraph ExternalAI["External AI Providers (Direct BYOK)"]
        OpenAI[OpenAI API]
        Gemini[Google Gemini API]
        Anthropic[Anthropic API]
        Custom[Custom OpenAI-Compatible]
    end

    subgraph Server["Backend Services"]
        NextAPI[Next.js App Router API]
        Collab[Hocuspocus Yjs Server]
        PG[(PostgreSQL + Prisma)]
        Blobs[(BlobStore / Object Storage)]
    end

    UI --> Canvas
    Toolbar --> Canvas
    Canvas <--> IDB
    Canvas <--> YDoc
    Toolbar --> BYOK
    BYOK -->|HTTPS + User Key| ExternalAI
    UI -->|REST JSON| NextAPI
    YDoc <-->|WSS| Collab
    NextAPI --> PG
    NextAPI --> Blobs
    Collab --> PG
```

### Key Layers
- **Frontend (`src/workspace/`, `src/app/`)**: Next.js 16 App Router, React 19, Tailwind CSS v4, shadcn/ui, Zustand.
- **Canvas Engine (`src/drawing/`)**: `ExcalidrawCanvas.tsx` wraps `@excalidraw/excalidraw` (`0.18.1`). A common scene mutation adapter bridges manual edits, AI generation, and Yjs CRDT updates.
- **Local Persistence (`src/local/`)**: Dexie IndexedDB database storing private drawings, scene snapshots, offline mutation queue, and non-secret UI preferences.
- **AI Studio (`src/ai/`)**: Provider abstraction (`openai`, `gemini`, `anthropic`, `custom`) with real-time SSE streaming (`streamStructuredDiagram`), `Fast` (default) & `Detailed` generation modes, NDJSON incremental event parser (`src/ai/stream-protocol.ts`), ELK.js layered orthogonal graph router (`src/ai/elk-layout.ts`) & geometry validator (`src/ai/geometry-check.ts`), `IncrementalLayoutCoordinator` (`src/ai/incremental-layout.ts`), queue-depth-adaptive `StreamingConstructionSession` (`src/ai/streaming-session.ts`), `GenerationMetricsTracker` (`src/ai/perf-metrics.ts`), volatile in-memory BYOK store, Zod structured diagram schemas, and `AICursorOverlay` (`src/ai/AICursorOverlay.tsx`) with Dexie-persisted preferences (`src/ai/construction-prefs.ts`).
- **Backend (`src/server/`)**: Prisma 7 + PostgreSQL (`User`, `Folder`, `Drawing`, `DrawingFile`, `Activity`, plus `DrawingMember`, `DrawingInvite`, `DrawingComment` for collaboration) and `BlobStore` for binary images/thumbnails.

---

## E. Data Flow

1. **Manual Canvas Edit**: Excalidraw `onChange` → `sceneFingerprint` check → IndexedDB local write → debounced `SaveQueue` → `PUT /api/drawings/:id/scene` (optimistic concurrency via `version`) → PostgreSQL.
2. **AI Generation**: Prompt + optional selected elements → `AIStudio` → BYOK Provider HTTPS call → Zod validation → Layout engine → Common Scene Adapter → Excalidraw `updateScene` → triggers standard local + cloud save flow.
3. **Collaboration Sync**: Local edit → Yjs `Y.Doc` transaction → Hocuspocus WebSocket → broadcast to room peers (with server-verified `Editor`/`Owner` role) → persisted snapshot to PostgreSQL.

---

## F. Important Technical Decisions

| Decision | Choice | Rationale & Trade-offs |
|---|---|---|
| **Canvas Engine** | `@excalidraw/excalidraw` 0.18.1 | Already integrated, MIT-licensed, battle-tested infinite canvas, native hand-drawn & clean vector primitives, built-in PNG/SVG/JSON export, and imperative `updateScene` API for editable AI output. |
| **UI Styling** | Tailwind v4 + CSS custom properties (`.ihd-canvas`) | Allows full visual alignment (left vertical toolbar, warm paper/clay palette) without forking Excalidraw internals. |
| **Local-First DB** | Dexie (IndexedDB) | Clean TypeScript schema, transactions, and reactive queries for offline private drawings and snapshots. |
| **AI BYOK Security** | Volatile in-memory Zustand store | Zero persistence of API keys in `localStorage`, IndexedDB, `sceneData`, or Postgres. Trade-off: user re-enters key per browser session (or optional WebCrypto session lock if explicitly requested). |
| **Latest AI Models** | Configurable per provider with latest defaults | Defaults target current flagship/fast models (`gpt-5.2` / `gpt-4.1`, `gemini-2.5-pro` / `gemini-2.5-flash`, `claude-sonnet-4-5` / `claude-opus-4-1`) while allowing custom model IDs. |
| **Collaboration CRDT** | Yjs + Hocuspocus | Industry-standard CRDT for shared JSON/array state + Awareness for cursors/presence, with server-side auth hooks. |

---

## G. Implementation Status

### Completed & Verified
- [x] **Workspace & Folder Management**: Nested folders, appearance (colors, icons, covers), pinning, drag-and-drop, favorites, recent, trash/restore, activity feed, `⌘K` command palette.
- [x] **PostgreSQL + Prisma 7 Backend**: `User`, `Folder`, `Drawing`, `DrawingFile`, `Activity` models and REST APIs.
- [x] **Blob Storage**: Filesystem `BlobStore` for drawing images and PNG thumbnails.
- [x] **Core Drawing Engine**: `ExcalidrawCanvas`, `DrawingEditor`, `SaveQueue` (debounced autosave + `409 VERSION_CONFLICT` handling), PNG/SVG/JSON export & import.
- [x] **Baseline Tests**: `typecheck`, `lint`, and 35 Vitest unit/integration tests passing.

- [x] **Design System & Editor Layout Refinement**: Rebranded to SketchAI, added `Private`/`Shared` visibility indicator and collaborator slot, moved tools to compact `LeftToolbar`, added `CanvasControls` (zoom + minimap), `SelectionBar`, `LayersPanel`, and dotted canvas background.
- [x] **Local-First Persistence (Dexie / IndexedDB)**: `SketchAILocalDB` (`src/local/db.ts`, `src/local/persistence.ts`) storing private drawings, capped local snapshots (20/drawing), offline sync queue, and non-secret preferences, wired into `DrawingEditor` and `EditorShell`.
- [x] **AI Studio (BYOK)**: Volatile in-memory BYOK key store (`src/ai/key-store.ts`) for OpenAI, Gemini, Anthropic, and Custom endpoints; Zod structured diagram schema (`src/ai/schema.ts`), layout & Excalidraw element compiler (`src/ai/compiler.ts`), staged generation animations, cancel/undo/regenerate, and contextual Edit/Expand/Restyle/Explain (`src/ai/AIStudioPanel.tsx`).

- [x] **Collaboration (Yjs + Hocuspocus)**: Private vs. Shared room mode (`DocumentVisibility`, `CollaboratorRole`, `DrawingMember`, `DrawingComment` in Prisma), server-enforced access control (`src/server/services/collaboration.ts`), `/api/drawings/[drawingId]/share` & `/comments` APIs, `YjsCollabRoom` + `y-indexeddb` + `HocuspocusProvider` (`src/collab/yjs-room.ts`), `LiveCursors`, `ShareDialog`, and standalone Hocuspocus server (`server/collab-server.ts`).

### Natural Language Canvas Control & Command Execution
- **Command Schema (`src/ai/commands/schema.ts`)**: Zod-validated allowlisted `CanvasCommand` union covering history (`undo`, `redo`, `undo_last_ai`, `restore_previous`), deletion (`delete_elements`, `delete_connectors`, `delete_group`, `clear_canvas`), creation (`create_shape`, `create_text`, `create_connector`, `duplicate_elements`, `group_elements`), transformation (`move_elements`, `resize_elements`, `rotate_elements`, `style_elements`, `align_elements`, `distribute_elements`, `rename_node`), and diagram operations (`reorganize_diagram`, `change_layout_direction`, `simplify_diagram`, `add_missing_connections`, `remove_unnecessary_connections`, `expand_section`).
- **Target Resolution (`src/ai/commands/target-resolver.ts`)**: Resolves targets via selection, exact IDs, bound text labels, element type, color, spatial position (`left`/`right`/`top`/`bottom`), ordinal (`first`, `2nd`, etc.), or group ID; returns `ambiguous` with candidate choices instead of guessing.
- **Deterministic Local Parser & LLM Fallback (`src/ai/commands/local-parser.ts`, `src/ai/commands/llm-planner.ts`)**: Instant local regex/grammar parser executes common commands with zero LLM latency, falling back to compact metadata-only BYOK planning when needed.
- **Command Executor & History (`src/ai/commands/executor.ts`, `src/collab/yjs-room.ts`)**: Executes validated mutations with internal snapshot undo/redo, `Y.UndoManager` (`local-canvas` origin), `captureUpdate: "NEVER"` during streaming frames vs `"IMMEDIATELY"` on final commits, confirmation prompts for `clear_canvas` and `delete_group`, and automatic rollback on failure.
- **UI Integration (`src/ai/AskSketchAIBar.tsx`, `src/ai/AICommandPalette.tsx`, `src/drawing/DrawingEditor.tsx`)**: Bottom command bar with instant execution, result banner + clickable Undo, confirmation buttons, ambiguity picker, and optional Web Speech voice input.

### Semantic AI Diagram Generation & Layout Pipeline
- **Semantic Schema (`src/ai/schema.ts`, `src/ai/providers.ts`)**: `aiNodeSchema` is strictly semantic (IDs, labels, optional `description`, `shape`, `layer`, `groupId`) with layout coordinates excluded/stripped; `groups` support logical service containers.
- **Graph Validation (`src/ai/graph-validator.ts`)**: `validateAndNormalizeGraph` validates unique node/edge IDs, valid endpoints, self-loops, duplicate relationships, empty labels, and complexity bounds while preserving distinct nodes that share labels.
- **Text Measurement (`src/ai/text-measure.ts`)**: Cached font/size/weight/line-height word-wrapping and padding calculator (`measureNodeGeometry`, `measureEdgeLabelSize`) ensuring titles and secondary descriptions fit inside node boundaries.
- **Hierarchical ELK Layout & Geometry Verification (`src/ai/elk-layout.ts`, `src/ai/geometry-check.ts`)**: Infers architectural layers (`client → gateway → application → business → worker → data`), builds ELK compound group containers, places edge labels, and validates node overlaps, edge-node/edge-label intersections, text overflow, and boundary path validity with automatic repair.
- **Streaming Reconciliation (`src/ai/incremental-layout.ts`, `src/ai/streaming-session.ts`)**: Renders progressive nodes/edges with measured dimensions and reconciles group containers, node bounds, orthogonal arrow routes, and edge labels together upon `generation_completed`.
- **AI Construction Timing (`src/ai/construction-controller.ts`, `src/ai/connector-path.ts`, `src/ai/AICursorOverlay.tsx`)**: Single-source-of-truth `ConnectorConstructionPath` (`sampleConnectorAtProgress`) synchronizes progressive orthogonal connector rendering with the cursor tip in the same `requestAnimationFrame` (`400–600ms` approach, `200ms` source pause, `900–1400ms` connector draw, `150–250ms` arrowhead reveal, `250–350ms` completion pause), paired with `allocateConnectorLanesAndPorts` and collinear-overlap/stacked-arrowhead validation.

- **Visual Design & Viewport Fit (`src/ai/design-tokens.ts`, `src/drawing/DrawingEditor.tsx`)**: Intentional high-contrast palette (`#FAF9F6` canvas, `#252824` primary text, `#FFFFFF` nodes, `#B8B5AD` borders, `#68665F` connectors, `#FFF1D6` decisions, `#E5F1EC` success, `#FCE9E5` error, `#C94F36` active AI accent), Phase A → B → C live construction (nodes stream progressively, ELK computes final routes before connector animation begins), and automatic `fitToViewport` (`viewportZoomFactor: 0.78`) + `captureUpdate: "IMMEDIATELY"` on completion.
- **Multi-Diagram Isolation & Shape Boundary Attachment (`src/ai/diagram-placement.ts`, `src/ai/elk-layout.ts`, `src/ai/geometry-check.ts`)**: `createDiagramId()` and `findAvailableDiagramOrigin()` isolate every new diagram in its own `groupIds` container and free canvas bounding box without context contamination; `snapPointToShapeBoundary` projects connector endpoints onto exact diamond rhombus boundaries and simplifies orthogonal back-edges.

### Pending
- [ ] Multi-user authentication & session provider (replacing `local-user` in `src/server/services/user.ts`).
- [ ] External object storage (S3/GCS) adapter for `BlobStore`.
- [ ] UI panel for canvas comment pins & reactions (backend API and schema are ready).

### Known Limitations & Technical Debt
- Single local user (`local-user` in `src/server/services/user.ts`) until multi-user/session auth is wired.
- Excalidraw deleted image blobs are retained for undo history across reloads.
- Test suite (`pnpm test`) requires a running PostgreSQL instance on `localhost:5432`.
