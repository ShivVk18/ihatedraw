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

_Wave 1 diagram engine. Status: **proposed** (the plan is waiting for approval). Until it lands, consumers code against these signatures with a `*.mock.ts`. Old `@outpost/ai/{schema,layout,render,diagram-model,diagram-session}` exports stay importable but are `@deprecated` from Wave 1. They are removed in Wave 2._

### `@outpost/core/diagram` — the diagram data model (Zod)
```ts
export const DIAGRAM_KINDS = ["flowchart","process","cycle","mindMap","conceptMap","timeline","hierarchy",
  "matrix","journey","labelled","causeEffect","argumentMap","architecture","er","sequence"] as const;
export const diagramKindSchema: z.ZodEnum<...>;            export type DiagramKind
export const edgeStyleSchema   = z.enum(["normal","dashed","bidirectional"]); export type EdgeStyle
export const DIAGRAM_LIMITS: { maxGroups: 6; minNodes: 3; maxNodes: 20; labelChars: 28; labelWords: 4;
  noteChars: 60; edgeLabelChars: 18; defaultEdgeLabels: 5; maxFields: 8; caveatChars: 100 };
export interface DiagramKindSpec {
  kind: DiagramKind; label: string;            // plain-language name ("Cycle", "SWOT / 2×2 / comparison")
  roles: readonly string[]; defaultRole: string;   // every kind also allows "question"
  groups: "none" | "optional" | "required";
  edgeLabelCap: number;                        // Infinity for conceptMap, er, sequence, argumentMap
  nodeRange: readonly [number, number];
}
export const DIAGRAM_KIND_SPECS: Record<DiagramKind, DiagramKindSpec>;
export const diagramGroupSchema;  export type DiagramGroup = { id: string; label: string }
export const diagramNodeSchema;   export type DiagramNode  = { id: string; label: string; role: string;
  group?: string; note?: string; order?: number; date?: string; fields?: string[] }
export const diagramEdgeSchema;   export type DiagramEdge  = { from: string; to: string; label?: string;
  style: EdgeStyle; order?: number }
export const diagramSchema;       export type Diagram = { kind: DiagramKind; title: string;
  groups: DiagramGroup[]; nodes: DiagramNode[]; edges: DiagramEdge[];
  caveat?: string; axes?: { x: string; y: string } }   // strict: valid after repair
export const diagramModelOutputSchema;   // lenient: what the model may return, before repair
```

### `@outpost/core/context` — field-aware context (shared with the Wave 2 agent)
```ts
export const boardModeSchema = z.enum(["study","teaching","research","team","tech","business","design","personal"]);
export type BoardMode
export const userLevelSchema = z.enum(["school","college","professional"]);  export type UserLevel
export const agentContextSchema = z.object({
  mode: boardModeSchema, field: z.string().trim().max(60).optional(),
  level: userLevelSchema, language: z.string().min(2).max(35).default("en"),  // BCP 47, e.g. "hi", "en-IN"
});
export type AgentContext = z.infer<typeof agentContextSchema>;
export const DEFAULT_AGENT_CONTEXT: AgentContext;   // { mode: "personal", level: "college", language: "en" }
```

### `@outpost/core/canvas-port` — what the diagram engine needs from the canvas (B implements it)
```ts
import type { CanvasElement, SketchCanvasAPI } from "./canvas-types";
export interface DiagramCanvasPort {
  getSceneElements(): readonly CanvasElement[];
  /** Live preview: add or replace by id. Not recorded in undo history; collaborators may see it. */
  upsertElements(elements: readonly CanvasElement[]): void;
  /** Final elements: replaces the live copies by id as ONE undo step, labelled for the history UI. */
  commitElements(elements: readonly CanvasElement[], opts: { label: string }): void;
  /** Removes live (uncommitted) elements, e.g. skeletons on cancel. Not recorded in undo history. */
  removeElements(ids: readonly string[]): void;
  scrollToContent: SketchCanvasAPI["scrollToContent"];      // the existing signature and options
  /** The visible scene rect (scene coordinates) and zoom: used to place the diagram and to follow the camera. */
  getViewport(): { x: number; y: number; width: number; height: number; zoom: number };
  /** Optional: agent cursor / presence ("agent · drawing…"). null hides it. */
  setAgentPresence?(p: { x: number; y: number; action: string } | null): void;
}
```

### `@outpost/ai/diagram` — the engine
```ts
// Model transport: injectable (browser BYOK fetch in Wave 1, the worker in Wave 2)
export interface ModelTurn { role: "user" | "model"; text: string }
export interface ModelRequest {
  system: string; turns: ModelTurn[]; responseJsonSchema: Record<string, unknown>;
  quality: "fast" | "detailed"; temperature: number; signal?: AbortSignal;
}
export interface ModelResponse { text: string; model: string; usage?: { inputTokens: number; outputTokens: number } }
export type ModelTransport = (req: ModelRequest) => Promise<ModelResponse>;
export function createGeminiTransport(opts: { apiKey: string; model: string; fetch?: typeof fetch }): ModelTransport;
export function createFixtureTransport(responses: readonly string[]): ModelTransport;   // tests and storybook

// 1. Generate
export interface GenerateDiagramOptions {
  transport: ModelTransport; quality?: "fast" | "detailed";   // default "fast"
  kind?: DiagramKind;                 // force a kind (the user picked it); otherwise the model chooses
  boardSummary?: string;              // ≤600 chars, e.g. from summarizeElementsForAI
  signal?: AbortSignal;
}
export interface GeneratedDiagram {
  diagram: Diagram; repairs: string[];
  timings: { modelMs: number; repairMs: number; attempts: 1 | 2 };
}
export function generateDiagram(prompt: string, context: AgentContext, opts: GenerateDiagramOptions): Promise<GeneratedDiagram>;
export function repairDiagram(raw: unknown, opts?: { kind?: DiagramKind }): { diagram: Diagram; repairs: string[] };
export class DiagramGenerationError extends Error {
  code: "MISSING_KEY" | "ABORTED" | "INVALID_OUTPUT" | "RATE_LIMITED" | "PROVIDER_ERROR";
}

// 2. Layout (pure geometry; top-left at origin, default {0,0})
export interface Point { x: number; y: number }
export interface Box extends Point { width: number; height: number }
export type LayoutRecipeId = "layered" | "tree" | "process" | "cycle" | "radialTree" | "timeline"
  | "matrix" | "journey" | "fishbone" | "sequence" | "labelled";
export interface LaidOutNode extends Box { id: string; node: DiagramNode }
export interface LaidOutGroup extends Box { id: string; group: DiagramGroup; container: boolean }
export interface LaidOutEdge { id: string; edge: DiagramEdge; points: Point[]; curved: boolean; label?: Box }
export interface LaidOutDecoration { id: string; kind: "line" | "text" | "frame"; box: Box; points?: Point[]; text?: string }
export interface DiagramGraph {
  diagram: Diagram; recipe: LayoutRecipeId;
  nodes: LaidOutNode[]; groups: LaidOutGroup[]; edges: LaidOutEdge[]; decorations: LaidOutDecoration[];
  bounds: Box; drawOrder: string[];   // node ids in the order they should appear
}
export function layoutDiagram(diagram: Diagram, opts?: { origin?: Point }): Promise<DiagramGraph>;
/** Moves the graph beside existing content (never on top), preferring the current viewport. */
export function placeDiagram(graph: DiagramGraph, existing: readonly CanvasElement[],
  viewport?: { x: number; y: number; width: number; height: number }): DiagramGraph;

// 3. Render to canvas elements (pure; every id starts "ai_"; customData { diagramId, role, specId })
export interface DiagramTheme { /* token hexes, font sizes, radii: mirrors §4 */ }
export const DEFAULT_DIAGRAM_THEME: DiagramTheme;
export interface RenderedDiagram {
  diagramId: string; elements: CanvasElement[]; skeletons: CanvasElement[];
  steps: Array<{ label: string; elementIds: string[]; replaces: string[]; focus: Point; kind: "group" | "decoration" | "node" | "edge" }>;
}
export function toCanvasElements(graph: DiagramGraph, theme?: DiagramTheme, opts?: { diagramId?: string }): RenderedDiagram;

// 4. Animate onto the canvas
export type InsertStatus = "running" | "paused" | "completed" | "cancelled";
export interface AnimateInsertOptions {
  stepMs?: number;        // 80 per card; edges at half that
  instant?: boolean;      // reduced motion / "instant" style: commit at once and fit
  follow?: boolean;       // camera follows a card that leaves the viewport (default true)
  undoLabel?: string;     // default "AI diagram"
  onStatus?(s: InsertStatus, stepLabel?: string): void;
  onFirstCard?(): void;
}
export interface InsertSession {
  readonly status: InsertStatus;
  pause(): void; resume(): void; skip(): void; cancel(): void;
  readonly done: Promise<{ status: "completed" | "cancelled"; ids: string[] }>;
}
export function animateInsert(canvas: DiagramCanvasPort, rendered: RenderedDiagram, opts?: AnimateInsertOptions): InsertSession;
/** For Replay: bumps versions past the current scene so redrawing over tombstones is a real change. */
export function prepareReplay(rendered: RenderedDiagram, scene: readonly CanvasElement[]): RenderedDiagram;
```
Typical call (B's panel, Wave 1):
```ts
const { diagram } = await generateDiagram(prompt, ctx, { transport: createGeminiTransport({ apiKey, model }), signal });
const graph = placeDiagram(await layoutDiagram(diagram), port.getSceneElements(), port.getViewport());
const session = animateInsert(port, toCanvasElements(graph), { instant: reducedMotion });
```

### Deferred to Wave 2 (names reserved)
`@outpost/core/ops`: `agentOpSchema` (a discriminated union of `addCard · updateCard · removeCard · connect · group · addDecision · askQuestion · writeSection · updateSection · linkCardToSection · addFlashcards · addQuiz`) and `agentRunSchema`. In Wave 1, nobody needs ops. They are published before Wave 2 coding.

## From Agent B
_Empty. To be published before Wave 1 coding: the design token names, the tool dock and composer component APIs, and the canvas-kit `CanvasHandle` (setActiveTool, scrollToContent, insertElements)._

## From Agent C
_Empty. To be published before Wave 1 coding: the auth/session helpers (`getSession`, `requireUser`, `requireOrgRole`), the DB access functions, the upload signed-URL API, and realtime auth-on-connect._

## Requests
_Format: `- [from X → owner Y] what is needed, why, by which wave.`_

- [from A → owner B] Implement `DiagramCanvasPort` (`@outpost/core/canvas-port`) on the canvas-kit handle, e.g. `toDiagramCanvasPort(handle): DiagramCanvasPort` in canvas-kit. Requirements:
  - `commitElements` must be exactly **one** undo step per AI run (today's `handleBeginAiRun` + `handleCommitAiElements` behaviour).
  - `upsertElements` and `removeElements` must stay out of history.
  - `getViewport` returns the visible scene rect.
  
  Why: `animateInsert` drives the canvas only through this port. Wave 1, before B's panel migration. A codes against a typed mock until then.
- [from A → owner B] In `rerouteBoundArrows` (`@outpost/canvas-kit/bindings`), when an arrow has `elbowed: false`, move only its bound endpoints and keep its straight or curved shape instead of re-routing it as an elbow. Why: cycle, mind map and fishbone arrows are not orthogonal, so moving a card would turn them into elbows. Wave 1, nice-to-have: those diagrams still draw correctly without it.
- [from A → owner B] Migrate `apps/web/src/ai/AIStudioPanel.tsx` (the "diagram", "flowchart" and "mind map" modes) to `@outpost/ai/diagram`:
  - pass `AgentContext` from the board and onboarding (until C's fields exist, use `DEFAULT_AGENT_CONTEXT` plus a UI pick)
  - add an optional kind picker with plain-language names from `DIAGRAM_KIND_SPECS[k].label`
  
  Why: A must not edit `apps/web`. Wave 1, after A merges (merge order A → B). When this is done, A deletes the deprecated v1/v2 code in Wave 2.
- [from A → owner B] Confirm the §4 token hex values that A mirrors in `DEFAULT_DIAGRAM_THEME`. Scene elements store literal colours, so they can't use CSS vars. Tell A in this file if any token changes. Wave 1.
- [from A → owner C] Prisma `Board.mode` and `User.level` enums must use exactly the values of `boardModeSchema` and `userLevelSchema` (`@outpost/core/context`). `User.language` should be a BCP 47 string. Why: they feed the agent's context block, and the core schema is the contract. Wave 1, with the §5 models.
- [from A → owner C] Expose `{ mode, field, language }` on the board DTO and `{ level, language }` on the session user, so the UI can build an `AgentContext`. Wave 1, non-blocking: A and B default until then.
- [from A → Orchestrator] Add a `GEMINI_API_KEY` to my local env only (not CI) to record fixtures and run `eval:live` for the < 8 s target. See PLAN → Agent A → Open questions 1–2. Wave 1.
