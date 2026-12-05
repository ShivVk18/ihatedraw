# Outpost — Contracts

Public interfaces between agents. Consumers code against what is listed here, or against a typed `*.mock.ts` until it lands. Only the owner of a section edits it. Everyone else adds entries under **Requests**.

Package import names: `@outpost/<package>`. A deep import of a file that is not listed in a package's `exports` is a contract violation.

---

## Phase 1 baseline (Orchestrator)

These are the entry points created by the monorepo move. They are the current `src/` modules, moved without API changes, and they are the starting surface each agent inherits.

| Package | Entry points (`exports`) | Owner from Wave 1 |
|---|---|---|
| `@outpost/core` | `./canvas-types` (CanvasElement, SceneData, BinaryFiles, …), `./contracts` (Zod DTOs, FOLDER_COLORS, FOLDER_ICONS, …) | A |
| `@outpost/ai` | `./*` → `src/*.ts` (config: provider presets, model routing and construction-pref defaults; schema, prompts, providers, elk-layout, layout, compiler, render, graph-validator, diagram-model, diagram-session, diagram-placement, streaming-session, construction-controller, incremental-layout, text-measure, geometry-check, connector-path, stream-protocol, perf-metrics, design-tokens), `./commands/*` | A |
| `@outpost/db` | `.` → `{ db, createDb, Prisma types }`; `./client` and `./enums` → generated Prisma client and enums. Plain Node, with **no** `server-only` guard (ADR-006). | C |
| `@outpost/ui` | `./components/*` (shadcn + DS components), `./lib/utils` (`cn`) | B |
| `@outpost/canvas-kit` | `./collab/yjs-room` (`YjsCollabRoom`, `pickPeerColor`, `AwarenessPeer`), `./collab/LiveCursors`, `./collab/CommentsOverlay`, `./collab/ShareDialog`, `./bindings` (arrow binding geometry) | B (`yjs-room` protocol shared with C) |
| `@outpost/config` | `./eslint` (shared flat config), `tsconfig/base.json`, `tsconfig/nextjs.json`, `tsconfig/library.json` | Orchestrator |

Realtime protocol (unchanged in Phase 1): Hocuspocus document name `drawing:<drawingId>`, auth token is the drawing's `shareToken`, Y.Map `"elements"` keyed by element id.

---

## From Agent A
_Empty. To be published before Wave 1 coding: `generateDiagram`, `layoutDiagram`, `toCanvasElements`, `animateInsert`, the Diagram Zod schema, and the agent op schemas._

## From Agent B
_Empty. To be published before Wave 1 coding: the design token names, the tool dock and composer component APIs, and the canvas-kit `CanvasHandle` (setActiveTool, scrollToContent, insertElements)._

## From Agent C
_Empty. To be published before Wave 1 coding: the auth/session helpers (`getSession`, `requireUser`, `requireOrgRole`), the DB access functions, the upload signed-URL API, and realtime auth-on-connect._

## Requests
_None yet. Format: `- [from X → owner Y] what is needed, why, by which wave.`_
