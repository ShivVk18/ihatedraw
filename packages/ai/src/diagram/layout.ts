/**
 * Kind → layout recipe, plus the shared finish: the title above the diagram,
 * the caveat chip below it, bounds, origin, and placement beside existing
 * content. Pure geometry; no canvas access.
 */
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import type { CanvasTheme } from "@sketchdoc/core/canvas-theme";
import { DEFAULT_CANVAS_THEME } from "@sketchdoc/core/canvas-theme";
import type { Diagram, DiagramKind } from "@sketchdoc/core/diagram";
import { bottom, graphBounds, overlaps, right, translateGraph } from "./geometry";
import type { Recipe, RecipeOutput } from "./layout-common";
import { textBox } from "./measure";
import { cycleRecipe } from "./recipes/cycle";
import { fishboneRecipe } from "./recipes/fishbone";
import { journeyRecipe, matrixRecipe } from "./recipes/grid";
import { labelledRecipe } from "./recipes/labelled";
import { layeredRecipe } from "./recipes/layered";
import { mindMapRecipe } from "./recipes/mind-map";
import { processRecipe } from "./recipes/process";
import { sequenceRecipe } from "./recipes/sequence";
import { timelineRecipe } from "./recipes/timeline";
import type { Box, DiagramGraph, Point } from "./types";

export const RECIPES: Readonly<Record<DiagramKind, Recipe>> = {
  architecture: layeredRecipe,
  flowchart: layeredRecipe,
  er: layeredRecipe,
  hierarchy: layeredRecipe,
  argumentMap: layeredRecipe,
  conceptMap: layeredRecipe,
  process: processRecipe,
  cycle: cycleRecipe,
  mindMap: mindMapRecipe,
  timeline: timelineRecipe,
  matrix: matrixRecipe,
  journey: journeyRecipe,
  causeEffect: fishboneRecipe,
  sequence: sequenceRecipe,
  labelled: labelledRecipe,
};

export interface LayoutOptions {
  /** Top-left corner of the result. Default {0,0}. */
  origin?: Point;
  theme?: CanvasTheme;
}

const TITLE_GAP = 20;

/** Lays out a repaired diagram. Coordinates are absolute, top-left at `origin`. */
export async function layoutDiagram(diagram: Diagram, opts: LayoutOptions = {}): Promise<DiagramGraph> {
  const theme = opts.theme ?? DEFAULT_CANVAS_THEME;
  const out: RecipeOutput = await RECIPES[diagram.kind](diagram, theme);
  const decorations = [...out.decorations];
  const content = graphBounds({ ...out, diagram, decorations });

  if (!out.titleDrawn) {
    const t = textBox(diagram.title, 0, 0, theme.font.titleSize, 700);
    decorations.push({
      id: "title",
      kind: "text",
      box: { ...t, x: content.x, y: content.y - TITLE_GAP - t.height },
      text: diagram.title,
      fontSize: theme.font.titleSize,
      solid: true,
    });
  }
  if (diagram.caveat) {
    const c = textBox(diagram.caveat, 0, 0, theme.font.noteSize, 500);
    const box: Box = { x: content.x, y: bottom(content) + 24, width: c.width + 20, height: c.height + 10 };
    decorations.push({ id: "caveat", kind: "chip", box, text: diagram.caveat, fontSize: theme.font.noteSize, solid: true, tone: "warm" });
  }

  const graph: DiagramGraph = {
    diagram,
    recipe: out.recipe,
    nodes: out.nodes,
    groups: out.groups,
    edges: out.edges,
    decorations,
    drawOrder: out.drawOrder,
    bounds: { x: 0, y: 0, width: 0, height: 0 },
  };
  graph.bounds = graphBounds(graph);
  const origin = opts.origin ?? { x: 0, y: 0 };
  return translateGraph(graph, origin.x - graph.bounds.x, origin.y - graph.bounds.y);
}

/** Bounds of the live (not deleted) scene, or null when empty. */
function sceneBounds(existing: readonly CanvasElement[]): Box | null {
  const live = existing.filter((e) => !e.isDeleted);
  if (!live.length) return null;
  const xs = live.flatMap((e) => [e.x, e.x + Math.abs(e.width)]);
  const ys = live.flatMap((e) => [e.y, e.y + Math.abs(e.height)]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  return { x: x0, y: y0, width: Math.max(...xs) - x0, height: Math.max(...ys) - y0 };
}

const PLACE_GAP = 120;

/**
 * Moves the graph beside existing content, never on top of it (§7). An empty
 * board puts it in the viewport (or at the origin); otherwise it goes to the
 * right of the content, top-aligned with it, and moves down if that spot is
 * taken.
 */
export function placeDiagram(
  graph: DiagramGraph,
  existing: readonly CanvasElement[],
  viewport?: { x: number; y: number; width: number; height: number },
): DiagramGraph {
  const b = graph.bounds;
  const content = sceneBounds(existing);
  let target: Point;
  if (!content) {
    target = viewport
      ? { x: viewport.x + Math.max(40, (viewport.width - b.width) / 2), y: viewport.y + Math.max(40, (viewport.height - b.height) / 2) }
      : { x: 0, y: 0 };
  } else {
    target = { x: right(content) + PLACE_GAP, y: content.y };
    const live = existing.filter((e) => !e.isDeleted);
    for (let i = 0; i < 50; i++) {
      const box = { x: target.x, y: target.y, width: b.width, height: b.height };
      if (!live.some((e) => overlaps(box, { x: e.x, y: e.y, width: Math.abs(e.width), height: Math.abs(e.height) }, 40))) break;
      target = { x: target.x, y: target.y + 200 };
    }
  }
  return translateGraph(graph, target.x - b.x, target.y - b.y);
}
