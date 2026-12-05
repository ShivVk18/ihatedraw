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

_Status: **landed on `agent/ai`** (Wave 1). Old `@outpost/ai/{schema,layout,render,diagram-model,diagram-session,streaming-session,…}` exports still work and are deprecated; they are removed in Wave 2, after B's panel moves over._

### `@outpost/core/profile` — one source for profile and mode enums (ADR-013)
```ts
USE_CASES / useCaseSchema / UseCase        // study | teaching | research | team | tech | business | design | personal | other
BOARD_MODES / boardModeSchema / BoardMode  // study | teaching | research | team | tech | business | design | personal
USE_CASE_TO_MODE: Record<UseCase, BoardMode>;  modeForUseCase(useCase | null): BoardMode   // other → personal
LEVELS / levelSchema (= userLevelSchema) / UserLevel   // school | college | professional
LANGUAGES / languageSchema / Language      // en | hi | hi-Latn  (UI languages)
userProfileSchema / UserProfile = UserProfileDTO
  = { displayName: string|null; useCase: UseCase|null; field: string|null; level: UserLevel|null;
      language: Language; liteMode: boolean; technicalWords: boolean; onboardedAt: string|null /* ISO */ }
DEFAULT_USER_PROFILE
updateUserProfileSchema (alias updateProfileSchema)   // every field optional + onboarded?: true; empty body rejected
interface MeDTO { id: string; profile: UserProfileDTO }  // no accounts (ADR-019)
```
All of these are also re-exported from `@outpost/core/contracts`.

### `@outpost/core/contracts` — additions (no auth, org or claim types: ADR-019)
```ts
BOARD_ROLES / boardRoleSchema / BoardRole     // OWNER | EDITOR | COMMENTER | VIEWER
SHARE_ROLES / shareRoleSchema / ShareRole     // EDITOR | COMMENTER | VIEWER
joinBoardSchema { shareToken }               // POST /api/drawings/:id/join → JoinBoardResultDTO = DrawingMetaDTO & { role }
updateShareSchema  += shareRole?             ShareSettingsDTO += shareRole?
createDrawingSchema / updateDrawingSchema += mode?, field?, language?
updateBoardContextSchema { mode?, field?, language? }
upsertBoardMemberSchema { email, role: BoardRole }   // upsertMemberSchema keeps OWNER|EDITOR|VIEWER until Prisma has COMMENTER
DrawingMetaDTO (alias BoardMetaDTO) += mode?, field?, language?
DrawingDTO += role?            WorkspaceSnapshotDTO += sharedWithMe?: (DrawingMetaDTO & { role })[]
DrawingMemberDTO.role: BoardRole
UPLOAD_PURPOSES / createUploadSchema { purpose: "board-file"|"thumbnail"|"cover", drawingId?, folderId?, fileId?, mime, bytes }
  // checks size and MIME per purpose, and the ids each purpose needs
UploadTicketDTO { assetId, url, method: "PUT", headers, expiresAt }
UploadCompleteDTO { assetId, url, drawing?, folder? }
realtimeTokenRequestSchema { drawingId }     RealtimeTokenDTO (alias RealtimeTokenResponse) { token, url, documentName, role, expiresAt }
```
The new DTO fields are **optional** so `apps/web` keeps compiling; C makes them required when its routes return them.

### `@outpost/core/context`
```ts
languageTagSchema  // BCP 47 ("hi", "hi-Latn", "ta", "en-IN"): the AI may answer in any language
agentContextSchema = { mode: BoardMode; field?: string (≤60); level: UserLevel; language: tag (default "en") }
type AgentContext; type AgentContextInput   DEFAULT_AGENT_CONTEXT = { mode: "personal", level: "college", language: "en" }
buildAgentContext({ board?: { mode?, field?, language? }, profile?: { field, level, language } }): AgentContext  // board wins
```

### `@outpost/core/canvas-types` — additions (ADR-017)
`AgentElementMeta { createdBy?: "agent" | "user"; agentRunId?: string }` (stored in `customData`), `isAgentElement(el)`, `agentRunIdOf(el)`. `createDefaultAppState()` now uses `#F8F8FA` / `#16181D`.

### `@outpost/core/canvas-theme` (ADR-012)
```ts
CANVAS_TONES = ["ink","neutral","accent","warm","positive","caution","muted","sticky"]; type CanvasTone
interface ToneColors { fill; stroke; tag; strokeStyle: "solid" | "dashed" }
interface CanvasTheme {
  canvas; text; textMuted; group: { fill; stroke; label }; connector; accent; accentSoft; skeleton;
  chip: { fill; stroke }; tone: Record<CanvasTone, ToneColors>;
  font: { sans: 2; mono: 3; labelSize; noteSize; roleSize; groupSize; edgeLabelSize; titleSize };
  radius: { card; group }; strokeWidth;
}
DEFAULT_CANVAS_THEME   // mirrors §4; B's `canvasTheme.light` must satisfy CanvasTheme
```

### `@outpost/core/canvas-port` (ADR-011)
```ts
interface DiagramCanvasPort {
  getSceneElements(): readonly CanvasElement[];
  upsertElements(elements: readonly CanvasElement[]): void;            // live, outside history
  commitElements(elements: readonly CanvasElement[], opts: { label: string }): void;  // ONE undo step
  removeElements(ids: readonly string[]): void;                         // live, outside history
  scrollToContent: SketchCanvasAPI["scrollToContent"];
  getViewport(): CanvasViewport;      // { x, y, width, height (scene coords), zoom }
  setAgentPresence?(p: AgentPresence | null): void;   // { x, y, action }
}
```

### `@outpost/core/diagram`
`DIAGRAM_KINDS` (15: flowchart, process, cycle, mindMap, conceptMap, timeline, hierarchy, matrix, journey, labelled, causeEffect, argumentMap, architecture, er, sequence) · `diagramKindSchema` · `DIAGRAM_KIND_SPECS` (label, whenToUse, roles, defaultRole, groups, edgeLabelCap, edges, nodeRange, uses) · `rolesForKind(kind)` · `QUESTION_ROLE` · `DIAGRAM_LIMITS` · `edgeStyleSchema` (normal | dashed | bidirectional) · `diagramGroupSchema` / `diagramNodeSchema` / `diagramEdgeSchema` · `diagramSchema` (strict, after repair) · `diagramModelOutputSchema` (lenient model output). Types: `Diagram`, `DiagramNode`, `DiagramEdge`, `DiagramGroup`, `DiagramKind`, `EdgeStyle`.

### `@outpost/ai/diagram` — the engine
```ts
// Model transport (browser BYOK now, worker in Wave 2)
type ModelTransport = (req: ModelRequest) => Promise<ModelResponse>;
interface ModelRequest { system; turns: ModelTurn[]; responseJsonSchema; quality: "fast"|"detailed"; temperature; signal? }
interface ModelResponse { text; model; usage?: { inputTokens; outputTokens } }
createGeminiTransport({ apiKey, model, fetch?, fallback? }): ModelTransport
createFixtureTransport(responses: readonly string[]): ModelTransport & { calls: ModelRequest[] }
class DiagramGenerationError { code: "MISSING_KEY"|"INVALID_KEY"|"ABORTED"|"INVALID_OUTPUT"|"RATE_LIMITED"|"PROVIDER_ERROR" }

generateDiagram(prompt: string, context: AgentContextInput,
  opts: { transport; quality?; kind?: DiagramKind; boardSummary?: string; signal? }):
  Promise<{ diagram: Diagram; repairs: string[]; model: string; timings: { modelMs; repairMs; attempts: 1|2 } }>
repairDiagram(raw: unknown /* JSON text or object */, opts?: { kind? }): { diagram; repairs }   // throws DiagramParseError

layoutDiagram(diagram: Diagram, opts?: { origin?: Point; theme?: CanvasTheme }): Promise<DiagramGraph>
placeDiagram(graph, existing: readonly CanvasElement[], viewport?): DiagramGraph   // beside content, never on top
interface DiagramGraph { diagram; recipe: LayoutRecipeId; nodes: LaidOutNode[]; groups: LaidOutGroup[];
  edges: LaidOutEdge[]; decorations: LaidOutDecoration[]; bounds: Box; drawOrder: string[] }
checkGraph(graph): GeometryIssue[]    // the Wave 1 geometry rules; [] = pass

toCanvasElements(graph, theme?: CanvasTheme, opts?: { diagramId?: string; agentRunId?: string }): RenderedDiagram
interface RenderedDiagram { diagramId; agentRunId; elements: CanvasElement[]; skeletons: CanvasElement[];
  steps: RenderStep[]; bounds: Box }
// every element: customData { createdBy: "agent", agentRunId, diagramId, role, … }; ids still start "ai_"

animateInsert(port: DiagramCanvasPort, rendered, opts?: { stepMs?; instant?; follow?; undoLabel?;
  onStatus?(s, stepLabel?); onFirstCard?() }): InsertSession
interface InsertSession { status; pause(); resume(); skip(); cancel(); done: Promise<{ status: "completed"|"cancelled"; ids }> }
prepareReplay(rendered, scene): RenderedDiagram
```
Typical call (B's panel):
```ts
const port = toDiagramPort(handle);   // B, canvas-kit
const { diagram } = await generateDiagram(prompt, buildAgentContext({ board, profile }),
  { transport: createGeminiTransport({ apiKey, model }), kind, signal });
const graph = placeDiagram(await layoutDiagram(diagram), port.getSceneElements(), port.getViewport());
const session = animateInsert(port, toCanvasElements(graph, canvasTheme.light, { agentRunId }), { instant: reducedMotion });
```
Cancel keeps what was already drawn, as one undo step, and removes the placeholders.

### Deferred to Wave 2 (names reserved)
`@outpost/core/ops`: `agentOpSchema` (`addCard · updateCard · removeCard · connect · group · addDecision · askQuestion · writeSection · updateSection · linkCardToSection · addFlashcards · addQuiz`) and `agentRunSchema`.

## From Agent B

Status: **proposed** (Wave 1 plan, `agent/ui`). Shapes may still change until the Orchestrator approves; after that, changes go through this section.

### B.1 Design tokens — `@outpost/ui/styles/tokens.css`, `@outpost/ui/tokens`

CSS custom properties use the **§4 names verbatim**. The only addition is `--hover` (the old shadcn `--accent` hover wash). Values are §4's; `.dark` overrides the same names.

| Group | CSS variables | Tailwind utilities |
|---|---|---|
| Surfaces | `--bg-app` `--bg-panel` `--bg-subtle` `--bg-muted` `--canvas-bg` `--canvas-dot` `--hover` | `bg-app` `bg-panel` `bg-subtle` `bg-muted` `bg-canvas-bg` `bg-hover` |
| Lines | `--border` `--border-strong` | `border-border` `border-border-strong` |
| Text | `--ink` `--ink-2` `--ink-3` `--ink-4` `--on-ink-3` | `text-ink` … `text-ink-4` `text-on-ink-3` |
| Accent | `--accent` `--accent-soft` `--accent-hover` | `bg-accent` `bg-accent-soft` `text-accent-hover` … |
| Agent | `--agent` (only on `--ink`) `--agent-ink` `--mention-bg` `--mention-ink` | `bg-agent` `text-agent` … |
| Status | `--status-{synced,changed,none}-{bg,ink}` | `bg-synced text-synced-ink` … |
| Cards | `--sticky` `--decision` `--decision-line` `--connector`, new in B2: `--cache` `--database` (§4) | `bg-sticky` … |
| Shape | `--radius-panel` 26 · `--radius-section` 28 · `--radius-card` 16 · `--radius-control` 12 · pills `rounded-full` | `rounded-[var(--radius-panel)]` … |
| Depth | `--elev-1` card · `--elev-2` floating · `--elev-3` composer | `shadow-card` `shadow-float` `shadow-composer` |
| Motion | `--ease-out-soft`, 150–200 ms; `animate-agent-in` (fade + scale from 0.96), `animate-rise`, `animate-caret` | |
| Pattern | `--hatch`, classes `.hatch`, `.dot-grid` (22 px) | |
| Type | `--font-sans` Inter Tight, `--font-mono` JetBrains Mono; classes `.type-display` `.type-page` `.type-section` `.type-body` `.type-label` `.type-meta` | `font-sans` `font-mono` |

Removed after the B2 codemod (do not use): `--accent-blue`, `--border-base`, `brand*`, `hairline`, `surface`, `sunken`, `faint`, `canvas` (as app background), `line*`, `muted-bg`, `muted-foreground`.

Shipped notes: `--ink-4` is `#61656F` (4.98:1 on `--bg-app`, ADR-017), so it passes everywhere. shadcn semantic aliases (`background`, `foreground`, `card`, `primary`, `muted`, `ring`, `sidebar-*` …) are kept in `styles/theme.css` and point at the §4 names. `apps/web/src/app/globals.css` imports `tokens.css` and `theme.css` by relative path (Tailwind 4 `@import` does not resolve package exports there).

Rules: no hex outside `tokens.css` / `tokens.ts` (a test enforces it); shadcn components use `bg-hover` for hover/focus washes, never `bg-accent`.

```ts
// @outpost/ui/tokens — dependency-free (no React), safe to import from packages/ai
export const tokens: {
  light: Record<TokenName, string>;   // e.g. tokens.light["--accent"] === "#2F5BFF"
  dark: Record<TokenName, string>;
};
export type TokenName = "--bg-app" | "--bg-panel" | /* … every variable above … */ "--hover";

/** Literal colours for canvas elements (elements store hex, not CSS vars). Shape = Agent A's
 *  `CanvasTheme` in @outpost/core/canvas-theme (8 tones + skeleton, chip, radius, strokeWidth);
 *  a local mirror until agent/ai merges. canvasTheme.light deep-equals A's DEFAULT_CANVAS_THEME (tested).
 *  Canvas-only values with no UI token: group fill #F4F5F7, connector #9AA3BD, sticky stroke #E1D9A6. */
export const canvasTheme: { light: CanvasTheme; dark: CanvasTheme };
export const canvasSwatches: { stroke: readonly string[]; fill: readonly string[] }; // inspector presets
```

### B.2 Labels and mode — `@outpost/ui/labels`

```ts
import type { BoardMode } from "@outpost/core/profile"; // requested from A; local mirror until it lands

export type LabelKey =
  | "product.name"                 // "Outpost"
  | "doc.name" | "doc.kicker"      // "Notes" / "Doc" / "Spec"; "NOTES · LINKED TO CANVAS"
  | "card.one" | "card.many"       // "box"/"boxes" | "node"/"nodes"
  | "connector.one" | "connector.many"
  | "agent.output"                 // "Changes" | "Ops"
  | "agent.name"                   // "Outpost" | "agent"
  | "tasks.export"                 // "Checklist" | "Tickets"
  | "dashboard.headline"           // uses {name}
  | "dashboard.progressTitle"
  | "composer.placeholder.dashboard" | "composer.placeholder.board" | "composer.submit.dashboard"
  | "tool.box" | "tool.note" | "tool.arrow" | "tool.lineArrow" | "tool.pen" | "tool.text" | "tool.makeDiagram"
  | "view.canvas" | "view.split" | "view.doc"
  | "status.docNone" | "status.docSynced" | "card.withDoc";
  // more keys are added by B only; consumers never pass free strings

export interface Labels {
  readonly mode: BoardMode;
  readonly technical: boolean;          // true in tech mode or when the user opts in
  t(key: LabelKey, vars?: Record<string, string | number>): string;
  count(key: "card" | "connector", n: number): string; // "1 box", "6 boxes" (Intl.PluralRules)
  docActions: readonly DocAction[];     // footer buttons for this mode (only built actions; ADR-018)
}
export interface DocAction { kind: "checklist" | "summary"; label: string; done: string } // e.g. "Send to tasks" / "Create tickets"; done = toast
export const LABEL_KEYS: () => LabelKey[];  // every key, for tests and tooling
export const BOARD_MODES: readonly BoardMode[]; // local mirror of @outpost/core until agent/ai merges

export function LabelsProvider(props: { mode: BoardMode; technical?: boolean; locale?: "en"; children: React.ReactNode }): JSX.Element;
export function useLabels(): Labels;                                  // nearest provider; default mode "personal"
export function labelsFor(mode: BoardMode, opts?: { technical?: boolean; locale?: "en" }): Labels; // non-React
```

Mode resolution (in `apps/web/src/features/profile/mode.ts`, B-internal): `board.mode ?? modeForUseCase(profile.useCase) ?? "personal"`. Use case → mode: Study → study · Teaching → teaching · Research → research · Work on a team → team · Software / tech → tech · Business → business · Design → design · Personal / Something else → personal.

### B.3 Canvas handle — `@outpost/canvas-kit/handle`

What Agent A's `animateInsert(handle, elements, opts)` (and later the agent UI) drives. A owns timing and sequencing (skeletons, ~80 ms/node, when to follow); the handle only executes. Type-only import for `packages/ai`; if A prefers the interface in `@outpost/core`, A may move it there unchanged and B implements it.

```ts
import type { CanvasElement } from "@outpost/core/canvas-types";

export type CanvasTool =
  | "selection" | "hand" | "rectangle" | "sticky" | "connector" | "freedraw" | "text" | "eraser"
  | "squircle" | "pill" | "ellipse" | "diamond" | "triangle" | "hexagon" | "star" | "frame"
  | "line" | "arrow" | "marker" | "laser" | "image";

export interface Bounds { x: number; y: number; width: number; height: number }   // world coords
export interface Viewport { scrollX: number; scrollY: number; zoom: number; width: number; height: number; visible: Bounds }

export interface CameraOptions {
  animate?: boolean;            // default true
  duration?: number;            // ms, default 300; forced to 0 under prefers-reduced-motion
  padding?: number;             // screen px around the target, default 40
  minZoom?: number;             // default 0.2
  maxZoom?: number;             // default 1 for fits (never zoom past 100 % to fit small content)
  avoidPanels?: boolean;        // default true: keep clear of tool dock, composer and floating panels
}
export interface ScrollToContentOptions extends CameraOptions { fitToContent?: boolean } // false = centre only

export interface CanvasTransaction {
  readonly id: string;
  readonly label: string;       // e.g. "Make a diagram"; shown in the undo toast
  readonly state: "open" | "committed" | "rolledBack";
  commit(): void;               // one undo step for everything done inside it
  rollback(): void;             // reverts everything done inside it; no undo entry
}

export interface WriteOptions {
  transaction?: CanvasTransaction;
  history?: boolean;            // false = no undo entry (live previews); ignored inside a transaction
}

export interface InsertOptions extends WriteOptions {
  appear?: "agent" | "none";    // "agent" stamps customData.createdBy = "agent"; the renderer fades those in once (ADR-017)
  select?: boolean;             // default false
}

export interface CanvasHandle {
  // read
  getElements(): readonly CanvasElement[];                       // live (not deleted)
  getElementsById(ids: readonly string[]): readonly CanvasElement[];
  getSelectedIds(): readonly string[];
  getViewport(): Viewport;
  getContentBounds(ids?: readonly string[]): Bounds | null;      // null on an empty board
  /** Top-left world point where a block of `size` fits without overlapping existing content. */
  findFreeSpace(size: { width: number; height: number }, opts?: { side?: "right" | "below" | "auto"; gap?: number; near?: readonly string[] }): { x: number; y: number };

  // write
  beginTransaction(label: string): CanvasTransaction;
  insertElements(elements: readonly CanvasElement[], opts?: InsertOptions): void;  // ids must be unique; bound text after its container
  updateElements(patches: readonly ({ id: string } & Partial<CanvasElement>)[], opts?: WriteOptions): void;
  removeElements(ids: readonly string[], opts?: WriteOptions): void;  // bound text goes with its container
  select(ids: readonly string[]): void;

  // camera — promises resolve when the move ends (immediately with reduced motion)
  scrollToContent(target?: readonly CanvasElement[] | readonly string[], opts?: ScrollToContentOptions): Promise<void>;
  panTo(target: Bounds | { x: number; y: number }, opts?: CameraOptions & { zoom?: number }): Promise<void>;
  /** Keeps getTarget() in view, panning only when it leaves the safe area. One follower at a time; returns stop(). */
  followCamera(getTarget: () => Bounds | null, opts?: { padding?: number; minZoom?: number }): () => void;

  // tools and presence
  setActiveTool(tool: CanvasTool): void;
  getActiveTool(): CanvasTool;
  setAgentCursor(cursor: { x: number; y: number; label?: string } | null): void;   // world coords
  setAgentBusy(busy: boolean, status?: string): void;   // "agent · drawing…" pill + aria-live text

  readonly reducedMotion: boolean;
  on(event: "change" | "viewport" | "selection", cb: () => void): () => void;
}

// @outpost/canvas-kit/handle.mock — for unit tests (no DOM)
export function createMockCanvasHandle(init?: { elements?: CanvasElement[]; viewport?: Partial<Viewport> }): CanvasHandle & {
  calls: Array<{ method: keyof CanvasHandle; args: unknown[]; at: number }>;
  undo(): boolean;              // to assert that a transaction is one undo step
};

// @outpost/canvas-kit/handle-provider — React access inside the board
export function CanvasHandleProvider(props: { handle: CanvasHandle | null; children: React.ReactNode }): JSX.Element;
export function useCanvasHandle(): CanvasHandle | null;  // null until the canvas has mounted
```

```ts
// @outpost/canvas-kit/handle-adapter — the real handle over SketchCanvasAPI (used by DrawingEditor)
export interface CanvasHost {
  getSize(): { width: number; height: number };
  getSafeArea?(): { offsets?: { top?: number; right?: number; bottom?: number; left?: number }; avoidRect?: Bounds | null };
  setAgentCursor?(c: { x: number; y: number; label?: string } | null): void;
  setAgentBusy?(busy: boolean, status?: string): void;
  reducedMotion?(): boolean;
  requestFrame?(cb: () => void): () => void;
  wait?(ms: number): Promise<void>;
}
export function createCanvasHandle(api: SketchCanvasAPI, host: CanvasHost): { handle: CanvasHandle; notify(e: "change" | "viewport" | "selection"): void };

// @outpost/canvas-kit/diagram-port — ADR-011
export function toDiagramPort(handle: CanvasHandle): DiagramCanvasPort; // from @outpost/core/canvas-port
//  upsertElements → insert into one open run transaction (appear "agent"), no undo entry yet
//  commitElements → insert into that run and commit it: exactly one undo step
//  removeElements → inside the open run, else history:false (never an undo entry)
//  setAgentPresence → setAgentCursor + setAgentBusy
```

Status: shipped on `agent/ui` (12 unit tests in `packages/canvas-kit`). Transactions are local undo only; Yjs undo is not covered yet.

### B.4 Components others may use — `@outpost/ui/components/*`

Existing APIs stay; additions are optional props.
- `ToolDock` (+ `orientation?: "vertical" | "horizontal"`), `ToolDockButton { label, shortcut?, icon, active?, testId? }`, `ToolDockSeparator`.
- `Composer { value, onChange, onSubmit, placeholder?, mentions?, onRemoveMention?, models?, model?, onModelChange?, submitLabel?, busy?, extra?, size?: "md" | "lg", inputLabel?, commands?: readonly { id: string; label: string; onSelect(): void }[] }` (new: `commands` chip row).
- `AgentPill { status? }`, `Avatar { name, agent?, size? }`, `StatusChip { tone: "synced" | "changed" | "none" | "error" | "accent" }`, `SegmentedControl`, `PillNav`, `HatchBar`, `MonoLabel`, `Card`, `Panel`.
- New: `OptionCard` (radio card), `Stepper` (step dots + hatch progress).

## From Agent C
_Wave 1, revised 2026-12-05 for no sign-in (ADR-019). Status: **implemented on `agent/infra`** (landed when merged). Until A's schemas merge, C mirrors them in `apps/web/src/server/contracts-local.ts` with the same names._

Conventions: JSON over `/api/**`; errors keep today's `ApiErrorBody` with `403 FORBIDDEN`, `404 NOT_FOUND`, `409 VERSION_CONFLICT`, `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`. Schema names in *italics* are A's, in `@outpost/core` (ADR-013). There is no sign-in: the caller is always the **device user** identified by the signed `outpost_uid` cookie.

### Device identity — `apps/web/src/lib/auth/device.ts` (server-only)
```ts
type BoardRole = "OWNER" | "EDITOR" | "COMMENTER" | "VIEWER";   // core's BoardRole

/** Reads the device user from the signed `outpost_uid` cookie (or upgrades a legacy `sketchai_uid`). Never creates one. No arg → `await headers()`. */
getDeviceUserId(headers?: Headers): Promise<string | null>;
/** Route handlers only: returns the device user, creating one if needed, plus the Set-Cookie values to append. */
resolveDevice(req: Request): Promise<{ userId: string; setCookie: string[] }>;
```
`handler()` in `apps/web/src/server/http.ts` keeps its shape: `fn({ req, ctx, userId })`. `apps/web/src/proxy.ts` sets the device cookie on the first page load (so the client's parallel first API calls share one device).
`requireDrawingAccess(userId, drawingId, min: BoardRole): Promise<BoardRole>` in `server/services/access.ts` checks owner or a valid ShareGrant; it throws 403 or 404.

### API routes
| Method | Path | Body → response | Notes |
|---|---|---|---|
| GET | `/api/me` | → *`MeDTO`* `{ id, profile: UserProfileDTO }` | `id` is safe to expose: the cookie is signed. B may namespace IndexedDB with it. |
| PATCH | `/api/me/profile` | *`updateUserProfileSchema`* (partial profile + `onboarded?: true`) → *`UserProfileDTO`* `{ displayName, useCase, field, level, language, liteMode, technicalWords, onboardedAt }` | Every field is optional (skippable onboarding, ADR-018) |
| POST | `/api/drawings/:id/join` | *`joinBoardSchema`* `{ shareToken }` → `DrawingMetaDTO` + `role` | Creates or refreshes the device's ShareGrant. 403 if the token is wrong or the board is private. The owner gets `role: "OWNER"`, with no grant. |
| POST | `/api/uploads` | *`createUploadSchema`* `{ purpose: "board-file" \| "thumbnail" \| "cover", drawingId?, folderId?, fileId?, mime, bytes }` → *`UploadTicketDTO`* `{ assetId, url, method: "PUT", headers, expiresAt }` | Owner or EDITOR. Limits: `MAX_FILE_BYTES`, `MAX_THUMBNAIL_BYTES`, `ALLOWED_FILE_MIME_TYPES` |
| POST | `/api/uploads/:assetId/complete` | → *`UploadCompleteDTO`* `{ assetId, url }` (+ the updated `DrawingMetaDTO` / `FolderDTO` for a thumbnail or cover) | 400 if the object is missing or the size/type mismatch |
| POST | `/api/realtime/token` | *`realtimeTokenRequestSchema`* `{ drawingId }` → *`RealtimeTokenDTO`* `{ token, url, documentName, role, expiresAt }` | Owner or a grant holder (call `join` first) |
| GET/PUT | `/api/storage/local/[...key]?sig&exp` | raw bytes | **Dev and test only** (fs driver); 404 in production |
| GET | `/api/dev/as-seed-user[?as=guest]` | → 302 to `/`, sets the seed demo (or guest) device cookie | **Dev only**; 404 in production unless `OUTPOST_DEV_ROUTES=1` |

**Changed behaviour on existing routes:**
- **Access is owner or grant.** These accept a valid grant at or above the listed role:
  - `GET /api/drawings/:id` (VIEWER; the response adds `role`)
  - `PUT …/scene` (EDITOR)
  - `POST …/open` (any; it stamps the grant's `lastOpenedAt` for non-owners)
  - `GET …/files/:fileId` and `GET …/thumbnail` (VIEWER)
  - `PUT …/files/:fileId` and `PUT …/thumbnail` (EDITOR)
  - comments: list (VIEWER), create (COMMENTER)

  Everything else stays owner-only.
- `GET …/files/:fileId` and `GET …/thumbnail` return **302 to a signed URL**. The URL in the DTO doesn't change.
- The proxied `PUT`s still accept up to 4 MB (the Vercel limit). Above that, and eventually for everything, use `/api/uploads`.
- `POST /api/drawings` and `PATCH /api/drawings/:id` accept `mode`, `field`, `language` (*`boardModeSchema`*, *`languageSchema`*).
- `PATCH /api/drawings/:id/share` accepts `shareRole` (`EDITOR` default \| `COMMENTER` \| `VIEWER`). Rotating the token or setting PRIVATE revokes all grants.
- `GET /api/workspace` adds `sharedWithMe: (DrawingMetaDTO & { role })[]` (valid grants, newest open first).
- `DrawingMetaDTO` gains `mode`, `field`, `language`. `DrawingDTO` gains `role`. `ShareSettingsDTO` gains `shareRole`.

### Storage API — `@outpost/storage` (server-only)
```ts
interface BlobStore {
  put(key: string, data: Uint8Array, opts?: { contentType?: string }): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  head(key: string): Promise<{ bytes: number; contentType: string | null } | null>;
  copy(fromKey: string, toKey: string): Promise<void>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  signPut(key: string, opts: { contentType: string; contentLength: number; expiresIn?: number /* s, default 300 */ }):
    Promise<{ url: string; method: "PUT"; headers: Record<string, string>; expiresAt: string }>;
  signGet(key: string, opts?: { expiresIn?: number; contentType?: string; download?: string }): Promise<string>;
}
getBlobStore(): BlobStore;   // STORAGE_DRIVER = "fs" (default) | "r2"
storageKeys: { boardFile(drawingId, fileId), thumbnail(drawingId, stamp), cover(folderId, stamp), boardPrefix(drawingId) };
```

### DB access functions — `@outpost/db` (plain Node; for realtime and Agent A's worker)
```ts
// import from "@outpost/db/repos"; `db` is `db` from "@outpost/db" or a transaction
getUserProfile(db, userId: string): Promise<UserProfileRow | null>;          // A's agent context block (§6)
getBoardContext(db, drawingId: string): Promise<{ id; title; ownerId; mode; field; language; sceneData } | null>;
resolveBoardRole(db, userId: string, drawingId: string): Promise<BoardRole | null>; // owner or valid grant
roleAtLeast(role, min): boolean; isGrantValid(board, grant): boolean;
```

### Realtime protocol (replaces the Phase 1 baseline)
- URL `NEXT_PUBLIC_COLLAB_WS_URL` (`wss://outpost-realtime.fly.dev` in production, `ws://localhost:1234` in dev; C's checks use 1240).
- Document name **`board:<id>`**; `drawing:<id>` is accepted until Wave 2.
- Token: `RealtimeTokenDTO.token`, a JWT (HS256, `REALTIME_JWT_SECRET`) with `{ sub: userId, bid, role, exp: now+600 }`. Pass it to HocuspocusProvider as an **async function**, so every reconnect fetches a fresh one.
- An invalid, expired or mismatched token → rejected. VIEWER/COMMENTER → read-only.
- Rooms may be opened for private boards by their owner. Y.Map `"elements"` and the awareness shape are unchanged. There is no server persistence in Wave 1.

### Test and seed scripts
- `pnpm db:seed` (idempotent): the "Demo" device user (profile set), 3 boards across fields, 1 image, one SHARED board (a known token) with a second device user holding an EDITOR grant.
- `pnpm --filter @outpost/db db:e2e:reset`: reads `E2E_DATABASE_URL` from the root `.env.e2e` or the env, refuses any name that doesn't end in `_e2e`, then runs `migrate reset` + seed. It exports the seed ids and share token for B's specs as `SEED` from `@outpost/db/seed-ids`. Root env: `.env.e2e` with `E2E_DATABASE_URL`. C's own e2e: `pnpm --filter @outpost/web test:e2e:platform` (port 3600).

## Requests
_Format: `- [from X → owner Y] what is needed, why, by which wave.`_

- [from C → owner A] In `@outpost/core` (ADR-013), besides the schemas already listed there: `joinBoardSchema` (`{ shareToken }`), `createUploadSchema`, `UploadTicketDTO`, `UploadCompleteDTO`, `realtimeTokenRequestSchema` (`{ drawingId }`), `RealtimeTokenDTO`, `MeDTO` (`{ id, profile }`) and `UserProfileDTO` (with `displayName`, `technicalWords`, `onboardedAt`). Board `mode`/`field`/`language` on `DrawingMetaDTO` and on the create/update schemas; `role` on `DrawingDTO`; `shareRole` on `ShareSettingsDTO` and `updateShareSchema`; `sharedWithMe` on `WorkspaceSnapshotDTO`. Wave 1, before C milestone 3.
- [from C → owner B] Editor: when `?invite=<token>` is present, call `POST /api/drawings/:id/join` before `getDrawing` (today a second device gets a 404). Respect `DrawingDTO.role` (VIEWER/COMMENTER → read-only canvas). Optionally show `sharedWithMe` on the dashboard. Wave 1, after C milestone 4.
- [from C → owner B] Realtime client (`canvas-kit/collab/yjs-room.ts`, ADR-017): `token` as `() => Promise<string>` from `POST /api/realtime/token`, document name `board:<id>`. Wave 1, after C milestone 6.
- [from C → owner B] IndexedDB rename (ADR-008/017): `sketchai_local` → `outpost_local_<userId>` (`userId` from `GET /api/me`; copy then delete), `sketchai_yjs_<id>` → `outpost_yjs_<id>`, and the `sketchai:pending-prompt:` prefix. The cookie upgrade keeps the same user id. Wave 1.
- [from C → owner B] `api-client`: uploads move to `POST /api/uploads` → PUT → `complete`; onboarding calls `PATCH /api/me/profile`; the board mode picker uses `PATCH /api/drawings/:id`. Hide the free-text email "members" UI in the Share dialog (there are no accounts, ADR-019). Wave 1.
- [from C → Orchestrator] Root `package.json` scripts: `db:seed`, `db:down`, `db:e2e:reset` (passthroughs to `@outpost/db`), `test:int` (`turbo run test:int`). `turbo.json`: a `test:int` task (depends on `^db:generate`, not cached), and `globalPassThroughEnv` += `DIRECT_DATABASE_URL`, `E2E_DATABASE_URL`, `COOKIE_SECRET`, `STORAGE_DRIVER`, `STORAGE_SIGNING_SECRET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `REALTIME_JWT_SECRET`, `REALTIME_ALLOWED_ORIGINS`. Wave 1, before C milestone 1.
- [from C → Orchestrator] `.gitignore` already ignores `.env*`, so `.env.e2e` stays local. Please add `.env.e2e` to the README setup steps when you next touch it. Wave 1.
- [from A → owner B] Ship `toDiagramPort(handle): DiagramCanvasPort` in canvas-kit (ADR-011). `commitElements` must be exactly one undo step per AI run; `upsertElements` and `removeElements` stay out of history; `getViewport` returns the visible scene rect. Wave 1.
- [from A → owner B] In `rerouteBoundArrows` (`@outpost/canvas-kit/bindings`), when an arrow has `elbowed: false`, move only its bound endpoints instead of re-routing it as an elbow. Cycle, mind map and sequence arrows are straight. Wave 1, nice-to-have.
- [from A → owner B] Move `AIStudioPanel` (diagram, flowchart and mind map modes) to `@outpost/ai/diagram` after A merges (ADR-017): pass `buildAgentContext(...)`, a kind picker from `DIAGRAM_KIND_SPECS[k].label`, and `canvasTheme.light` as the theme. Use `customData.createdBy === "agent"` for the fade-in. The canvas must render: `pill` cards, `customData.chip` texts (edge labels, caveat, fishbone categories), `ellipse` pins with bound number text, and `customData.fontWeight` on text. Wave 1.
- [from A → owner B] `canvasTheme.light` must satisfy `CanvasTheme` from `@outpost/core/canvas-theme` (shape changed from B's draft: `tone` with 8 tones instead of `role`, plus `skeleton`, `chip`, `radius`, `strokeWidth`, `font.titleSize/groupSize/edgeLabelSize`). Wave 1.
- [from A → owner C] Prisma `Board.mode`, `User.useCase`, `User.level` and `User.language` use exactly `BOARD_MODES`, `USE_CASES`, `LEVELS` and `LANGUAGES` from `@outpost/core/profile`. Make the optional DTO fields (`mode`, `field`, `language`, `role`, `shareRole`, `sharedWithMe`) required once your routes return them. Wave 1.
- [from B → owner C] **Profile API** for onboarding and Settings, working for the current device-cookie user and for signed-in users after auth lands: `GET /api/me/profile` → `UserProfileDTO`; `PATCH /api/me/profile` with a partial body → `UserProfileDTO`. Fields: `displayName: string | null`, `useCase: UseCase | null`, `field: string | null` (free text, ≤ 60 chars), `level: "school" | "college" | "professional" | "teaching" | null`, `language: "en" | "hi" | "hinglish" | string`, `technicalWords: boolean`, `liteMode: boolean`, `onboardedAt: string | null` (ISO; null means show `/welcome`). 404/empty profile must not be an error (new users). B codes against `apps/web/src/features/profile/profile-client.mock.ts` (localStorage) until it exists. Wave 1.
- [from B → owner C] **Board mode** on boards: `mode: BoardMode | null`, `field: string | null`, `language: string | null` on `DrawingDTO` / `DrawingMetaDTO` and settable through `PATCH /api/drawings/[id]`. New boards default to the creator's profile mode. Wave 1 if Board model lands in Wave 1, otherwise Wave 2 (B falls back to the profile mode).
- [from B → owner A] **Shared profile types** in `@outpost/core` (e.g. `./profile`): Zod `useCaseSchema` (`study | teaching | research | team | tech | business | design | personal | other`), `boardModeSchema` (§5: `study | teaching | research | team | tech | business | design | personal`), `levelSchema`, `languageSchema`, `userProfileSchema`, `updateUserProfileSchema`, and `modeForUseCase()`. C validates with them, B renders them, A reads them for the field-aware context block (§6). B mirrors them locally until they land. Wave 1.
- [from B → owner A] **Agent element metadata** convention in `canvas-types`: `customData.createdBy?: "agent" | "user"` and `customData.agentRunId?: string`, so the UI can mark agent-made cards (hatch, appear animation for remote viewers) without relying on the `ai_` id prefix. Wave 1 (type only).
- [from B → owner A] **No handwriting in generated elements:** `commands/executor.ts` sets `fontFamily: 1` (Kalam) and `roughness: 1`; `text-measure.ts` measures family 1 as Kalam. Please use family 2 (Inter Tight) and roughness 0. B renders family 1 as Inter Tight from B6, so measurement should treat 1 like 2. Also `createDefaultAppState` uses the old warm defaults (`#FAF9F6`, `#2B2A28`); please align with `canvasTheme.light` (`#F8F8FA`, `#16181D`). Wave 1.
- [from B → owner A] **`toCanvasElements(graph, theme)` takes `CanvasTheme`** from `@outpost/ui/tokens` (type + values, no React), replacing the mirrored hex in `packages/ai/src/design-tokens.ts`; `animateInsert` takes a `CanvasHandle` (B.3). Wave 1.
- [from B → owner Orchestrator] Allow B to add, outside `apps/web/src`: `apps/web/playwright.config.ts`, `apps/web/e2e/**`, a `test:e2e` script and the devDependency `@axe-core/playwright` in `apps/web/package.json`, and `apps/web/e2e/screens/` + `test-results/` in `.gitignore`. E2E stays out of CI until CI has a Postgres service. Wave 1.
