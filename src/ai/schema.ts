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

/* ===========================================================================
 * Diagram spec v2: the model decides WHAT is in the diagram; layout.ts and
 * render.ts decide WHERE things go and HOW they look. No coordinates here.
 * ========================================================================= */

export const DIAGRAM_NODE_TYPES = [
  "client",
  "edge",
  "gateway",
  "service",
  "database",
  "cache",
  "queue",
  "worker",
  "external",
] as const;
export type DiagramNodeType = (typeof DIAGRAM_NODE_TYPES)[number];

export const DIAGRAM_LIMITS = {
  minGroups: 2,
  maxGroups: 5,
  minNodes: 5,
  maxNodes: 14,
  labelChars: 24,
  labelWords: 3,
  noteChars: 48,
  edgeLabelChars: 16,
  maxEdgeLabels: 4,
} as const;

export const diagramNodeSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1),
  type: z.enum(DIAGRAM_NODE_TYPES),
  group: z.string().trim().min(1),
  note: z.string().trim().optional(),
});
export type DiagramNode = z.infer<typeof diagramNodeSchema>;

export const diagramEdgeSchema = z.object({
  from: z.string().trim().min(1),
  to: z.string().trim().min(1),
  label: z.string().trim().optional(),
  kind: z.enum(["sync", "async"]).default("sync"),
});
export type DiagramEdge = z.infer<typeof diagramEdgeSchema>;

export const diagramGroupSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1),
});
export type DiagramGroup = z.infer<typeof diagramGroupSchema>;

export const diagramSpecSchema = z.object({
  title: z.string().trim().min(1),
  groups: z.array(diagramGroupSchema).min(DIAGRAM_LIMITS.minGroups).max(DIAGRAM_LIMITS.maxGroups),
  nodes: z.array(diagramNodeSchema).min(DIAGRAM_LIMITS.minNodes).max(DIAGRAM_LIMITS.maxNodes),
  edges: z.array(diagramEdgeSchema),
});
export type DiagramSpec = z.infer<typeof diagramSpecSchema>;

/** Lenient variant used as a last resort when the model ignores the counts. */
const lenientDiagramSpecSchema = diagramSpecSchema.extend({
  title: z.string().trim().default("Diagram"),
  groups: z.array(diagramGroupSchema).default([]),
  nodes: z.array(diagramNodeSchema).min(1),
  edges: z.array(diagramEdgeSchema).default([]),
});

/**
 * JSON schema handed to Gemini (`responseSchema`, OpenAPI subset). Mirrors
 * `diagramSpecSchema`; length limits are enforced afterwards by `repairDiagram`.
 */
export const DIAGRAM_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    groups: {
      type: "ARRAY",
      minItems: DIAGRAM_LIMITS.minGroups,
      maxItems: DIAGRAM_LIMITS.maxGroups,
      items: {
        type: "OBJECT",
        properties: { id: { type: "STRING" }, label: { type: "STRING" } },
        required: ["id", "label"],
        propertyOrdering: ["id", "label"],
      },
    },
    nodes: {
      type: "ARRAY",
      minItems: DIAGRAM_LIMITS.minNodes,
      maxItems: DIAGRAM_LIMITS.maxNodes,
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          label: { type: "STRING" },
          type: { type: "STRING", enum: [...DIAGRAM_NODE_TYPES] },
          group: { type: "STRING" },
          note: { type: "STRING" },
        },
        required: ["id", "label", "type", "group"],
        propertyOrdering: ["id", "label", "type", "group", "note"],
      },
    },
    edges: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          from: { type: "STRING" },
          to: { type: "STRING" },
          label: { type: "STRING" },
          kind: { type: "STRING", enum: ["sync", "async"] },
        },
        required: ["from", "to", "kind"],
        propertyOrdering: ["from", "to", "label", "kind"],
      },
    },
  },
  required: ["title", "groups", "nodes", "edges"],
  propertyOrdering: ["title", "groups", "nodes", "edges"],
} as const;

export class DiagramParseError extends Error {
  constructor(
    message: string,
    /** Short, model-readable description of what was wrong. */
    readonly detail: string,
  ) {
    super(message);
    this.name = "DiagramParseError";
  }
}

function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = fence ? fence[1]!.trim() : trimmed;
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new DiagramParseError("AI returned invalid JSON.", `Invalid JSON: ${(err as Error).message}`);
  }
}

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
}

/** Strict parse: JSON → Zod (counts enforced) → repair. Throws DiagramParseError. */
export function parseDiagramSpec(raw: string): DiagramSpec {
  const json = extractJson(raw);
  const result = diagramSpecSchema.safeParse(json);
  if (!result.success) {
    throw new DiagramParseError("AI returned a diagram that does not match the schema.", formatZodIssues(result.error));
  }
  return repairDiagram(result.data);
}

/** Last-resort parse that accepts out-of-range counts and repairs them. */
export function parseDiagramSpecLenient(raw: string): DiagramSpec {
  const json = extractJson(raw);
  const result = lenientDiagramSpecSchema.safeParse(json);
  if (!result.success) {
    throw new DiagramParseError("AI returned a diagram that does not match the schema.", formatZodIssues(result.error));
  }
  return repairDiagram(result.data);
}

/** Cuts text to at most `maxChars` (on a word boundary when possible) and `maxWords`. */
export function clampText(text: string, maxChars: number, maxWords = Infinity): string {
  let words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length > maxWords) words = words.slice(0, maxWords);
  let out = words.join(" ");
  if (out.length <= maxChars) return out;
  out = out.slice(0, maxChars);
  const lastSpace = out.lastIndexOf(" ");
  if (lastSpace > maxChars * 0.5) out = out.slice(0, lastSpace);
  return out.replace(/[\s\-–—,;:/]+$/, "");
}

const OTHER_GROUP: DiagramGroup = { id: "other", label: "Other" };

/**
 * Makes a parsed spec safe to lay out:
 * - trims labels / notes / edge labels to their limits,
 * - drops duplicate nodes, unknown-endpoint, self-loop and duplicate edges,
 * - moves nodes with an unknown group into "Other", drops empty groups,
 * - keeps at most `maxEdgeLabels` edge labels and the node / group caps.
 */
export function repairDiagram(input: DiagramSpec): DiagramSpec {
  const L = DIAGRAM_LIMITS;

  const groups: DiagramGroup[] = [];
  const groupIds = new Set<string>();
  for (const g of input.groups) {
    if (groupIds.has(g.id)) continue;
    groupIds.add(g.id);
    groups.push({ id: g.id, label: clampText(g.label, 28, 4) || g.id });
  }

  const nodes: DiagramNode[] = [];
  const nodeIds = new Set<string>();
  for (const n of input.nodes) {
    if (nodeIds.has(n.id) || nodes.length >= L.maxNodes) continue;
    nodeIds.add(n.id);
    const note = n.note ? clampText(n.note, L.noteChars) : "";
    nodes.push({
      id: n.id,
      label: clampText(n.label, L.labelChars, L.labelWords) || n.id,
      type: n.type,
      group: n.group,
      ...(note ? { note } : {}),
    });
  }

  // Unknown groups → "Other". If there are more groups than allowed, fold the
  // smallest extras into "Other" too.
  const sizeOf = (gid: string) => nodes.filter((n) => n.group === gid).length;
  let keptGroups = groups.filter((g) => sizeOf(g.id) > 0);
  if (keptGroups.length > L.maxGroups) {
    const bySize = [...keptGroups].sort((a, b) => sizeOf(b.id) - sizeOf(a.id));
    const keep = new Set(bySize.slice(0, L.maxGroups - 1).map((g) => g.id));
    keptGroups = keptGroups.filter((g) => keep.has(g.id));
  }
  const keptIds = new Set(keptGroups.map((g) => g.id));
  let needsOther = false;
  for (const n of nodes) {
    if (!keptIds.has(n.group)) {
      n.group = OTHER_GROUP.id;
      needsOther = true;
    }
  }
  if (needsOther) {
    const existingOther = keptGroups.find((g) => g.id === OTHER_GROUP.id);
    if (!existingOther) keptGroups.push({ ...OTHER_GROUP });
  }

  const edges: DiagramEdge[] = [];
  const seenEdges = new Set<string>();
  let labelled = 0;
  for (const e of input.edges) {
    if (!nodeIds.has(e.from) || !nodeIds.has(e.to) || e.from === e.to) continue;
    const key = `${e.from}->${e.to}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);
    let label = e.label ? clampText(e.label, L.edgeLabelChars) : "";
    if (label && labelled >= L.maxEdgeLabels) label = "";
    if (label) labelled += 1;
    edges.push({ from: e.from, to: e.to, kind: e.kind ?? "sync", ...(label ? { label } : {}) });
  }

  return {
    title: clampText(input.title || "Diagram", 80),
    groups: keptGroups,
    nodes,
    edges,
  };
}
