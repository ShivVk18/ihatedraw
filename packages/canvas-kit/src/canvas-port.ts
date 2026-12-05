/**
 * TODO(agent/ai merge): delete this file and import `DiagramCanvasPort` from
 * `@outpost/core/canvas-port`. Until Agent A's branch lands it mirrors A's
 * contract (agent/ai:docs/CONTRACTS.md → "From Agent A") exactly.
 */
import type { CanvasElement, SketchCanvasAPI } from "@outpost/core/canvas-types";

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
  getViewport(): { x: number; y: number; width: number; height: number; zoom: number };
  /** Optional: agent cursor / presence ("agent · drawing…"). null hides it. */
  setAgentPresence?(p: { x: number; y: number; action: string } | null): void;
}
