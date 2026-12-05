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
