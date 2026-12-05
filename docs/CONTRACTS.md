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
_Empty. To be published before Wave 1 coding: the design token names, the tool dock and composer component APIs, and the canvas-kit `CanvasHandle` (setActiveTool, scrollToContent, insertElements)._

## From Agent C
_Empty. To be published before Wave 1 coding: the auth/session helpers (`getSession`, `requireUser`, `requireOrgRole`), the DB access functions, the upload signed-URL API, and realtime auth-on-connect._

## Requests
_Format: `- [from X → owner Y] what is needed, why, by which wave.`_

- [from A → owner B] Ship `toDiagramPort(handle): DiagramCanvasPort` in canvas-kit (ADR-011). `commitElements` must be exactly one undo step per AI run; `upsertElements` and `removeElements` stay out of history; `getViewport` returns the visible scene rect. Wave 1.
- [from A → owner B] In `rerouteBoundArrows` (`@outpost/canvas-kit/bindings`), when an arrow has `elbowed: false`, move only its bound endpoints instead of re-routing it as an elbow. Cycle, mind map and sequence arrows are straight. Wave 1, nice-to-have.
- [from A → owner B] Move `AIStudioPanel` (diagram, flowchart and mind map modes) to `@outpost/ai/diagram` after A merges (ADR-017): pass `buildAgentContext(...)`, a kind picker from `DIAGRAM_KIND_SPECS[k].label`, and `canvasTheme.light` as the theme. Use `customData.createdBy === "agent"` for the fade-in. The canvas must render: `pill` cards, `customData.chip` texts (edge labels, caveat, fishbone categories), `ellipse` pins with bound number text, and `customData.fontWeight` on text. Wave 1.
- [from A → owner B] `canvasTheme.light` must satisfy `CanvasTheme` from `@outpost/core/canvas-theme` (shape changed from B's draft: `tone` with 8 tones instead of `role`, plus `skeleton`, `chip`, `radius`, `strokeWidth`, `font.titleSize/groupSize/edgeLabelSize`). Wave 1.
- [from A → owner C] Prisma `Board.mode`, `User.useCase`, `User.level` and `User.language` use exactly `BOARD_MODES`, `USE_CASES`, `LEVELS` and `LANGUAGES` from `@outpost/core/profile`. Make the optional DTO fields (`mode`, `field`, `language`, `role`, `shareRole`, `sharedWithMe`) required once your routes return them. Wave 1.
