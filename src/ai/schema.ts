import { z } from "zod";

export const aiGenerationModeSchema = z.enum([
  "diagram",
  "flowchart",
  "mindmap",
  "illustration",
  "edit",
  "expand",
  "restyle",
  "explain",
]);
export type AIGenerationMode = z.infer<typeof aiGenerationModeSchema>;

export const aiNodeShapeSchema = z.enum(["rectangle", "ellipse", "diamond", "text"]);
export type AINodeShape = z.infer<typeof aiNodeShapeSchema>;

export const aiArchitectureLayerSchema = z.enum([
  "client",
  "gateway",
  "application",
  "business",
  "data",
  "worker",
]);
export type AIArchitectureLayer = z.infer<typeof aiArchitectureLayerSchema>;

/**
 * Pure semantic node schema for LLM output.
 * Layout coordinates (x, y, width, height) are intentionally excluded and
 * stripped so all geometry is computed deterministically by the layout engine.
 */
export const aiNodeSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(240),
  description: z.string().trim().max(240).optional(),
  shape: aiNodeShapeSchema.default("rectangle"),
  layer: aiArchitectureLayerSchema.optional(),
  groupId: z.string().trim().min(1).max(64).optional(),
  strokeColor: z.string().max(32).optional(),
  backgroundColor: z.string().max(32).optional(),
  fillStyle: z.enum(["hachure", "cross-hatch", "solid"]).optional(),
});
export type AINode = z.infer<typeof aiNodeSchema>;

export const aiGroupSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(120),
  layer: aiArchitectureLayerSchema.optional(),
});
export type AIGroup = z.infer<typeof aiGroupSchema>;

export const aiEdgeSchema = z.object({
  id: z.string().trim().max(64).optional(),
  from: z.string().trim().min(1).max(64),
  to: z.string().trim().min(1).max(64),
  label: z.string().trim().max(120).optional(),
  style: z.enum(["solid", "dashed", "dotted"]).optional(),
  endArrowhead: z.enum(["arrow", "none"]).optional(),
});
export type AIEdge = z.infer<typeof aiEdgeSchema>;

export const structuredDiagramSchema = z.object({
  title: z.string().max(120).optional(),
  groups: z.array(aiGroupSchema).max(20).optional(),
  nodes: z.array(aiNodeSchema).max(60).default([]),
  edges: z.array(aiEdgeSchema).max(120).default([]),
  explanation: z.string().max(4000).optional(),
});
export type StructuredDiagram = z.infer<typeof structuredDiagramSchema>;

/** Internal layout-engine node input allowing pre-measured or existing canvas dimensions. */
export type LayoutNodeInput = AINode & {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
};

export interface LayoutDiagramInput {
  title?: string;
  groups?: AIGroup[];
  nodes: LayoutNodeInput[];
  edges: AIEdge[];
  explanation?: string;
}

export function parseStructuredDiagram(raw: string): StructuredDiagram {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const parsed: unknown = JSON.parse(jsonText);
  return structuredDiagramSchema.parse(parsed);
}
