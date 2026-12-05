/**
 * What the diagram engine needs from the canvas (ADR-011). Agent B's
 * `toDiagramPort(handle)` in canvas-kit implements it; tests use a plain object.
 */
import type { CanvasElement, SketchCanvasAPI } from "./canvas-types";

export interface CanvasViewport {
  /** Visible scene rect in scene coordinates. */
  x: number;
  y: number;
  width: number;
  height: number;
  zoom: number;
}

export interface AgentPresence {
  x: number;
  y: number;
  /** Short plain-language action, e.g. "Drawing Citrate". */
  action: string;
}

export interface DiagramCanvasPort {
  getSceneElements(): readonly CanvasElement[];
  /** Live preview: add or replace by id. Not recorded in undo history; collaborators may see it. */
  upsertElements(elements: readonly CanvasElement[]): void;
  /** Final elements: replaces the live copies by id as ONE undo step, labelled for the history UI. */
  commitElements(elements: readonly CanvasElement[], opts: { label: string }): void;
  /** Removes live (uncommitted) elements, e.g. skeletons on cancel. Not recorded in undo history. */
  removeElements(ids: readonly string[]): void;
  scrollToContent: SketchCanvasAPI["scrollToContent"];
  /** The visible scene rect (scene coordinates) and zoom. */
  getViewport(): CanvasViewport;
  /** Agent cursor / presence ("agent · drawing…"). null hides it. */
  setAgentPresence?(presence: AgentPresence | null): void;
}
