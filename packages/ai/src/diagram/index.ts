/**
 * @sketchdoc/ai/diagram — the Wave 1 diagram engine (§7).
 *
 *   const { diagram } = await generateDiagram(prompt, ctx, { transport: createGeminiTransport({ apiKey, model }) });
 *   const graph = placeDiagram(await layoutDiagram(diagram), port.getSceneElements(), port.getViewport());
 *   const session = animateInsert(port, toCanvasElements(graph, theme), { instant: reducedMotion });
 */
export { generateDiagram, type GenerateDiagramOptions, type GeneratedDiagram } from "./generate";
export {
  createFixtureTransport,
  checkGeminiKey,
  createGeminiTransport,
  DiagramGenerationError,
  type DiagramErrorCode,
  type GeminiTransportOptions,
  type ModelAttachment,
  type ModelRequest,
  type ModelResponse,
  type ModelTransport,
  type ModelTurn,
} from "./transport";
export { DiagramParseError, readPartialDiagram, repairDiagram, type PartialDiagram, type RepairResult } from "./repair";
export { DIAGRAM_SYSTEM_PROMPT, buildContextBlock, buildDiagramUserMessage, diagramResponseJsonSchema } from "./prompt";
export { layoutDiagram, placeDiagram, RECIPES, type LayoutOptions } from "./layout";
export { toCanvasElements, createDiagramId, type RenderedDiagram, type RenderOptions, type RenderStep } from "./render";
export {
  animateInsert,
  prepareReplay,
  DIAGRAM_STEP_MS,
  type AnimateInsertOptions,
  type InsertResult,
  type InsertSession,
  type InsertStatus,
} from "./insert";
export { createDraft, type DraftOptions, type DraftSession } from "./draft";
export {
  createGenerationEmitter,
  type CardProgress,
  type GenerationEmitter,
  type GenerationEvents,
  type GenerationListener,
  type GenerationStats,
  type SceneRect,
} from "./events";
export { checkGraph, READABLE_VIEWPORT, type GeometryIssue } from "./check";
export type {
  Box,
  CardShape,
  DiagramGraph,
  LaidOutDecoration,
  LaidOutEdge,
  LaidOutGroup,
  LaidOutNode,
  LayoutRecipeId,
  Point,
} from "./types";
