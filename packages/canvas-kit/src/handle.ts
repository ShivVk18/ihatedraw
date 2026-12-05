/**
 * The canvas handle: what the board UI and the AI diagram engine (through
 * `toDiagramPort`) use to drive the canvas. Contract: docs/CONTRACTS.md →
 * "From Agent B" → B.3. The handle executes; callers own timing and sequencing.
 */
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import type { Bounds } from "./geometry";

export type { Bounds } from "./geometry";

export type CanvasTool =
  | "selection"
  | "hand"
  | "rectangle"
  | "sticky"
  | "connector"
  | "freedraw"
  | "text"
  | "eraser"
  | "squircle"
  | "pill"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "hexagon"
  | "star"
  | "frame"
  | "line"
  | "arrow"
  | "marker"
  | "laser"
  | "image";

export interface Viewport {
  scrollX: number;
  scrollY: number;
  zoom: number;
  /** Canvas size in screen px. */
  width: number;
  height: number;
  /** The visible scene rectangle. */
  visible: Bounds;
}

export interface CameraOptions {
  /** Default true. */
  animate?: boolean;
  /** ms, default 300; forced to 0 under prefers-reduced-motion. */
  duration?: number;
  /** Screen px kept clear around the target, default 40. */
  padding?: number;
  /** Default 0.2. */
  minZoom?: number;
  /** Default 1: fits never zoom past 100 %. */
  maxZoom?: number;
  /** Default true: keep clear of the tool dock, composer and floating panels. */
  avoidPanels?: boolean;
}

export interface ScrollToContentOptions extends CameraOptions {
  /** false = centre without changing zoom. */
  fitToContent?: boolean;
}

export interface CanvasTransaction {
  readonly id: string;
  /** Shown in the undo toast, e.g. "Make a diagram". */
  readonly label: string;
  /** Closes the step: one undo reverts everything done inside it. */
  commit(): void;
  /** Reverts everything done inside it, without an undo entry. */
  rollback(): void;
  readonly state: "open" | "committed" | "rolledBack";
}

export interface InsertOptions {
  /** "agent" = fade + scale in from 0.96 and `customData.createdBy = "agent"`. Default "none". */
  appear?: "agent" | "none";
  select?: boolean;
  transaction?: CanvasTransaction;
}

export interface WriteOptions {
  transaction?: CanvasTransaction;
  /** Outside history: no undo entry (live previews). Ignored inside a transaction. */
  history?: boolean;
}

export type CanvasEvent = "change" | "viewport" | "selection";

export interface AgentCursor {
  x: number;
  y: number;
  label?: string;
}

export interface CanvasHandle {
  getElements(): readonly CanvasElement[];
  getElementsById(ids: readonly string[]): readonly CanvasElement[];
  getSelectedIds(): readonly string[];
  getViewport(): Viewport;
  getContentBounds(ids?: readonly string[]): Bounds | null;
  /** Top-left scene point where a block of `size` fits without overlapping existing content. */
  findFreeSpace(
    size: { width: number; height: number },
    opts?: { side?: "right" | "below" | "auto"; gap?: number; near?: readonly string[] },
  ): { x: number; y: number };

  beginTransaction(label: string): CanvasTransaction;
  insertElements(elements: readonly CanvasElement[], opts?: InsertOptions): void;
  updateElements(patches: readonly ({ id: string } & Partial<CanvasElement>)[], opts?: WriteOptions): void;
  removeElements(ids: readonly string[], opts?: WriteOptions): void;
  select(ids: readonly string[]): void;

  scrollToContent(target?: readonly CanvasElement[] | readonly string[], opts?: ScrollToContentOptions): Promise<void>;
  panTo(target: Bounds | { x: number; y: number }, opts?: CameraOptions & { zoom?: number }): Promise<void>;
  /** Keeps getTarget() in view, panning only when it leaves the safe area. One follower at a time. */
  followCamera(getTarget: () => Bounds | null, opts?: { padding?: number; minZoom?: number }): () => void;

  setActiveTool(tool: CanvasTool): void;
  getActiveTool(): CanvasTool;
  setAgentCursor(cursor: AgentCursor | null): void;
  setAgentBusy(busy: boolean, status?: string): void;

  readonly reducedMotion: boolean;
  on(event: CanvasEvent, cb: () => void): () => void;
}
