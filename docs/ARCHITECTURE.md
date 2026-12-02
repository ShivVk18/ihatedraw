# SketchAI — Architecture & Design System

## 1. Visual Identity: *Swiss Editorial Workbench*

| Token | Value | Role |
|---|---|---|
| `--background` (Paper) | `#F8F6F2` | Primary drafting canvas & warm neutral background |
| `--foreground` (Graphite) | `#2B2A28` | Primary ink, UI text, and default canvas stroke |
| `--muted-foreground` (Grey) | `#77756F` | Secondary labels, metadata, inactive icons |
| `--brand` (Vermilion) | `#C94832` | Restrained primary accent (active tool, selection handles, Export) |
| `--brand-soft` | `#FCE8E1` | Subtle active/selected surface tint |
| `--hairline` (Stone) | `#D9D4C9` | `1px` borders, dividers, and instrument outlines |

### Typography Hierarchy
- **Primary UI (`Manrope`)**: Navigation, toolbar tooltips, inspector controls, buttons, menus, dialogs.
- **Editorial (`Instrument Serif`)**: Document titles, workspace display headings, editorial slide/section headers.
- **Technical (`Geist Mono`)**: Coordinates (`X`, `Y`, `W`, `H`), zoom %, keyboard shortcuts (`⌘K`, `⌘J`), timestamps, version numbers.
- **Canvas Typography**: Independent from UI chrome. Defaults to clean sans-serif (`Helvetica` / `Nunito` / `Cascadia` in Excalidraw), with handwritten styles strictly opt-in.

## 2. System Layers

- **Frontend (`src/app/`, `src/workspace/`, `src/drawing/`)**: Next.js 16 App Router, React 19, Tailwind CSS v4, shadcn/ui, Zustand, Excalidraw `0.18.1` (wrapped solely in `ExcalidrawCanvas.tsx`).
- **Local-First Persistence (`src/local/`)**: Dexie IndexedDB (`SketchAILocalDB`) for private drawings, local snapshots (20/drawing), offline sync queue, and non-secret preferences.
- **AI Engine (`src/ai/`)**: Volatile in-memory BYOK key store (`useBYOKStore`) supporting OpenAI, Google Gemini, Anthropic, and custom OpenAI-compatible endpoints; Zod-validated structured diagram compiler (`compiler.ts`) producing editable Excalidraw elements.
- **Collaboration (`src/collab/`, `src/server/services/collaboration.ts`, `server/collab-server.ts`)**: Yjs CRDT (`Y.Map` + `y-indexeddb` + `HocuspocusProvider`), Awareness live cursors, `Y.UndoManager`, PostgreSQL-enforced `OWNER` / `EDITOR` / `VIEWER` permissions, and object-level comments.
- **AI Semantic Layout Pipeline (`src/ai/schema.ts`, `src/ai/graph-validator.ts`, `src/ai/text-measure.ts`, `src/ai/elk-layout.ts`, `src/ai/geometry-check.ts`, `src/ai/design-tokens.ts`, `src/ai/diagram-placement.ts`)**: Strictly separates LLM semantic generation from deterministic ELK hierarchical layout, cached text measurement, compound group containers, intentional semantic palette, per-diagram ownership/placement isolation, diamond boundary projection, Phase A/B/C streaming construction, and full geometric collision/overflow validation.
