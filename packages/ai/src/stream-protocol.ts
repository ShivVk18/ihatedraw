import { z } from "zod";
import { aiEdgeSchema, aiGenerationModeSchema, aiNodeSchema } from "./schema";

export const generationStartedEventSchema = z.object({
  type: z.literal("generation_started"),
  mode: aiGenerationModeSchema.optional(),
  timestamp: z.number().optional(),
});

export const planningStartedEventSchema = z.object({
  type: z.literal("planning_started"),
  title: z.string().max(120).optional(),
  summary: z.string().max(400).optional(),
});

export const groupCreatedEventSchema = z.object({
  type: z.literal("group_created"),
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  nodeIds: z.array(z.string()).default([]),
});

export const nodeCreatedEventSchema = z.object({
  type: z.literal("node_created"),
  node: aiNodeSchema,
});

export const edgeCreatedEventSchema = z.object({
  type: z.literal("edge_created"),
  edge: aiEdgeSchema,
});

export const nodeUpdatedEventSchema = z.object({
  type: z.literal("node_updated"),
  id: z.string().min(1).max(64),
  patch: aiNodeSchema.partial(),
});

export const layoutUpdatedEventSchema = z.object({
  type: z.literal("layout_updated"),
  positions: z.record(
    z.string(),
    z.object({
      x: z.number().finite(),
      y: z.number().finite(),
      width: z.number().finite().optional(),
      height: z.number().finite().optional(),
    }),
  ),
});

export const generationCompletedEventSchema = z.object({
  type: z.literal("generation_completed"),
  title: z.string().max(120).optional(),
  explanation: z.string().max(4000).optional(),
});

export const generationErrorEventSchema = z.object({
  type: z.literal("generation_error"),
  code: z.string().max(64).default("STREAM_ERROR"),
  message: z.string().max(500),
});

export const streamEventSchema = z.discriminatedUnion("type", [
  generationStartedEventSchema,
  planningStartedEventSchema,
  groupCreatedEventSchema,
  nodeCreatedEventSchema,
  edgeCreatedEventSchema,
  nodeUpdatedEventSchema,
  layoutUpdatedEventSchema,
  generationCompletedEventSchema,
  generationErrorEventSchema,
]);

export type AIStreamEvent = z.infer<typeof streamEventSchema>;

/**
 * Incrementally parses NDJSON (one JSON event per line) from raw LLM token chunks.
 * Ignores markdown code fences and never emits partial or malformed JSON.
 */
export class IncrementalEventParser {
  private buffer = "";
  private readonly seenNodeIds = new Set<string>();
  private readonly seenEdgeKeys = new Set<string>();

  push(chunk: string): AIStreamEvent[] {
    this.buffer += chunk;
    const events: AIStreamEvent[] = [];

    let newlineIdx: number;
    while ((newlineIdx = this.buffer.indexOf("\n")) !== -1) {
      const line = this.buffer.slice(0, newlineIdx).trim();
      this.buffer = this.buffer.slice(newlineIdx + 1);
      const parsed = this.tryParseLine(line);
      if (parsed) events.push(...parsed);
    }

    return events;
  }

  flush(): AIStreamEvent[] {
    const remaining = this.buffer.trim();
    this.buffer = "";
    if (!remaining) return [];
    return this.tryParseLine(remaining) ?? [];
  }

  private tryParseLine(line: string): AIStreamEvent[] | null {
    if (!line || line.startsWith("```")) return null;
    try {
      const raw: unknown = JSON.parse(line);
      const single = streamEventSchema.safeParse(raw);
      if (single.success) {
        return this.deduplicate(single.data);
      }

      // Fallback: if a model emitted a complete { nodes, edges } object in one shot
      if (raw && typeof raw === "object" && ("nodes" in raw || "explanation" in raw)) {
        const obj = raw as {
          title?: string;
          explanation?: string;
          nodes?: unknown[];
          edges?: unknown[];
        };
        const out: AIStreamEvent[] = [];
        if (Array.isArray(obj.nodes)) {
          for (const n of obj.nodes) {
            const nodeRes = aiNodeSchema.safeParse(n);
            if (nodeRes.success) {
              out.push(...this.deduplicate({ type: "node_created", node: nodeRes.data }));
            }
          }
        }
        if (Array.isArray(obj.edges)) {
          for (const e of obj.edges) {
            const edgeRes = aiEdgeSchema.safeParse(e);
            if (edgeRes.success) {
              out.push(...this.deduplicate({ type: "edge_created", edge: edgeRes.data }));
            }
          }
        }
        if (obj.explanation) {
          out.push({ type: "generation_completed", title: obj.title, explanation: obj.explanation });
        }
        return out;
      }
    } catch {
      // Malformed or partial line — ignore safely.
    }
    return null;
  }

  private deduplicate(event: AIStreamEvent): AIStreamEvent[] {
    if (event.type === "node_created") {
      if (this.seenNodeIds.has(event.node.id)) return [];
      this.seenNodeIds.add(event.node.id);
    } else if (event.type === "edge_created") {
      const key = event.edge.id ?? `${event.edge.from}->${event.edge.to}:${event.edge.label ?? ""}`;
      if (this.seenEdgeKeys.has(key)) return [];
      this.seenEdgeKeys.add(key);
    }
    return [event];
  }
}
