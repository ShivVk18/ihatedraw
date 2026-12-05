import type { GenerationQualityMode } from "./key-store";

/** System instruction for diagram generation (spec v2). */
export const DIAGRAM_SYSTEM_PROMPT = `You design clear software and product diagrams. Return ONLY JSON matching the provided schema.
Rules:
- 6–14 nodes. Group them into 3–5 groups named by role (e.g. Clients, Edge, Services, Data, Analytics). Every node belongs to exactly one group.
- Node labels: ≤3 words, Title Case, no punctuation. Add a note only when it adds real information (e.g. "base62 IDs", "TTL 24h", "read replicas").
- Pick the most specific type for each node (database, cache, queue, worker, gateway…).
- Edges follow the main request flow from left to right. Mark event/stream edges kind "async".
- Label at most 4 edges: only those that explain the flow (e.g. "POST /shorten", "301 redirect", "click event"). Leave the rest unlabeled.
- Before answering, silently check the design for components this kind of system normally needs and add any that are missing (example for a URL shortener: ID/key generator, cache in front of redirects, analytics pipeline, rate limiting).
- No duplicate nodes, no orphan nodes, no edge to itself.`;

export const DETAILED_PROMPT_SUFFIX =
  "Prefer completeness: include failure handling, scaling notes in node notes, and observability if relevant.";

/**
 * Plain-text version of the response schema for providers without native
 * structured output (OpenAI-compatible / Anthropic paths).
 */
export const DIAGRAM_SCHEMA_HINT = `JSON shape:
{ "title": string,
  "groups": [{ "id": string, "label": string }],            // 2–5
  "nodes": [{ "id": string, "label": string, "type": "client"|"edge"|"gateway"|"service"|"database"|"cache"|"queue"|"worker"|"external", "group": string, "note"?: string }],  // 5–14
  "edges": [{ "from": string, "to": string, "label"?: string, "kind": "sync"|"async" }] }`;

export function buildDiagramUserMessage(prompt: string, quality: GenerationQualityMode, contextSummary?: string): string {
  const parts = [prompt.trim()];
  if (contextSummary) parts.unshift(`Existing canvas context:\n${contextSummary}\n`);
  if (quality === "detailed") parts.push("", DETAILED_PROMPT_SUFFIX);
  return parts.join("\n");
}

/** Appended on the single retry after a schema / JSON failure. */
export function buildRepairMessage(detail: string): string {
  return `Your previous answer did not validate: ${detail}\nReturn the corrected JSON only, matching the schema exactly.`;
}
