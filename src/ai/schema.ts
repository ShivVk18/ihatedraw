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

export const aiNodeSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(240),
  shape: aiNodeShapeSchema.default("rectangle"),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  width: z.number().finite().min(40).max(800).optional(),
  height: z.number().finite().min(28).max(600).optional(),
  strokeColor: z.string().max(32).optional(),
  backgroundColor: z.string().max(32).optional(),
  fillStyle: z.enum(["hachure", "cross-hatch", "solid"]).optional(),
});
export type AINode = z.infer<typeof aiNodeSchema>;

export const aiEdgeSchema = z.object({
  id: z.string().max(64).optional(),
  from: z.string().min(1).max(64),
  to: z.string().min(1).max(64),
  label: z.string().max(120).optional(),
  style: z.enum(["solid", "dashed", "dotted"]).optional(),
  endArrowhead: z.enum(["arrow", "none"]).optional(),
});
export type AIEdge = z.infer<typeof aiEdgeSchema>;

export const structuredDiagramSchema = z.object({
  title: z.string().max(120).optional(),
  nodes: z.array(aiNodeSchema).max(60).default([]),
  edges: z.array(aiEdgeSchema).max(100).default([]),
  explanation: z.string().max(4000).optional(),
});
export type StructuredDiagram = z.infer<typeof structuredDiagramSchema>;

export function parseStructuredDiagram(raw: string): StructuredDiagram {
  // Strip optional markdown code fences if the model wrapped JSON.
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const jsonText = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const parsed: unknown = JSON.parse(jsonText);
  return structuredDiagramSchema.parse(parsed);
}
