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
_Empty. To be published before Wave 1 coding: the auth/session helpers (`getSession`, `requireUser`, `requireOrgRole`), the DB access functions, the upload signed-URL API, and realtime auth-on-connect._

## Requests
_Format: `- [from X → owner Y] what is needed, why, by which wave.`_

- [from B → owner C] **Profile API** for onboarding and Settings, working for the current device-cookie user and for signed-in users after auth lands: `GET /api/me/profile` → `UserProfileDTO`; `PATCH /api/me/profile` with a partial body → `UserProfileDTO`. Fields: `displayName: string | null`, `useCase: UseCase | null`, `field: string | null` (free text, ≤ 60 chars), `level: "school" | "college" | "professional" | "teaching" | null`, `language: "en" | "hi" | "hinglish" | string`, `technicalWords: boolean`, `liteMode: boolean`, `onboardedAt: string | null` (ISO; null means show `/welcome`). 404/empty profile must not be an error (new users). B codes against `apps/web/src/features/profile/profile-client.mock.ts` (localStorage) until it exists. Wave 1.
- [from B → owner C] **Board mode** on boards: `mode: BoardMode | null`, `field: string | null`, `language: string | null` on `DrawingDTO` / `DrawingMetaDTO` and settable through `PATCH /api/drawings/[id]`. New boards default to the creator's profile mode. Wave 1 if Board model lands in Wave 1, otherwise Wave 2 (B falls back to the profile mode).
- [from B → owner A] **Shared profile types** in `@outpost/core` (e.g. `./profile`): Zod `useCaseSchema` (`study | teaching | research | team | tech | business | design | personal | other`), `boardModeSchema` (§5: `study | teaching | research | team | tech | business | design | personal`), `levelSchema`, `languageSchema`, `userProfileSchema`, `updateUserProfileSchema`, and `modeForUseCase()`. C validates with them, B renders them, A reads them for the field-aware context block (§6). B mirrors them locally until they land. Wave 1.
- [from B → owner A] **Agent element metadata** convention in `canvas-types`: `customData.createdBy?: "agent" | "user"` and `customData.agentRunId?: string`, so the UI can mark agent-made cards (hatch, appear animation for remote viewers) without relying on the `ai_` id prefix. Wave 1 (type only).
- [from B → owner A] **No handwriting in generated elements:** `commands/executor.ts` sets `fontFamily: 1` (Kalam) and `roughness: 1`; `text-measure.ts` measures family 1 as Kalam. Please use family 2 (Inter Tight) and roughness 0. B renders family 1 as Inter Tight from B6, so measurement should treat 1 like 2. Also `createDefaultAppState` uses the old warm defaults (`#FAF9F6`, `#2B2A28`); please align with `canvasTheme.light` (`#F8F8FA`, `#16181D`). Wave 1.
- [from B → owner A] **`toCanvasElements(graph, theme)` takes `CanvasTheme`** from `@outpost/ui/tokens` (type + values, no React), replacing the mirrored hex in `packages/ai/src/design-tokens.ts`; `animateInsert` takes a `CanvasHandle` (B.3). Wave 1.
- [from B → owner Orchestrator] Allow B to add, outside `apps/web/src`: `apps/web/playwright.config.ts`, `apps/web/e2e/**`, a `test:e2e` script and the devDependency `@axe-core/playwright` in `apps/web/package.json`, and `apps/web/e2e/screens/` + `test-results/` in `.gitignore`. E2E stays out of CI until CI has a Postgres service. Wave 1.
