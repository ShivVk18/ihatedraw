/**
 * Field-aware prompts (§6, §7). The system prompt is static (cacheable); the
 * context block at the top of the user turn carries mode, field, level and
 * language. Both are generated from DIAGRAM_KIND_SPECS.
 */
import type { AgentContext, BoardMode, UserLevel } from "@sketchdoc/core/context";
import {
  DIAGRAM_KINDS,
  DIAGRAM_KIND_SPECS,
  DIAGRAM_LIMITS as L,
  EDGE_STYLES,
  QUESTION_ROLE,
  rolesForKind,
  type DiagramKind,
} from "@sketchdoc/core/diagram";

function kindCatalogue(): string {
  return DIAGRAM_KINDS.map((k) => {
    const s = DIAGRAM_KIND_SPECS[k];
    const extras: string[] = [];
    if (s.groups === "required") extras.push(`groups REQUIRED = ${s.groupMeaning}`);
    else if (s.groups === "optional") extras.push(`groups optional = ${s.groupMeaning}`);
    else extras.push("no groups");
    if (s.edges === "implicit") extras.push("no edges needed (layout links them)");
    if (s.uses?.includes("order")) extras.push("set order 0,1,2…");
    if (s.uses?.includes("date")) extras.push("date when known");
    if (s.uses?.includes("fields")) extras.push("fields = columns, mark keys like \"id PK\", \"user_id FK\"");
    if (s.uses?.includes("axes")) extras.push("axes {x,y} for a 2×2");
    return `- ${k}: ${s.whenToUse}. roles: ${s.roles.join(", ")}. ${extras.join("; ")}.`;
  }).join("\n");
}

export const DIAGRAM_SYSTEM_PROMPT = `You turn a person's request into one clear diagram. You work for anyone in any field: students, teachers, researchers, business owners, engineers. Return ONLY JSON matching the response schema.

Pick the kind experts in that field would draw for this topic:
${kindCatalogue()}

Rules:
- Use the field's correct terms. Labels: at most ${L.labelWords} words and ${L.labelChars} characters; put detail in "note" (≤${L.noteChars} characters), only when it adds real information.
- ${L.minNodes}–${L.maxNodes} nodes. Every node has an id, a label and a role from its kind's list (or "${QUESTION_ROLE}").
- Use 3–6 groups when grouping helps. Every node in a grouped kind belongs to one group.
- Edges: from/to node ids, style ${EDGE_STYLES.join(" | ")}. Label only the edges that explain the flow (at most ${L.defaultEdgeLabels}, ≤${L.edgeLabelChars} characters); concept maps, ER, sequence and argument maps may label every edge.
- Before answering, silently check for steps or parts that are normally included and add any that are missing (e.g. a cache or key generator in a URL shortener; the inputs and outputs of each step of a cycle; all four SWOT boxes).
- Only include facts you are confident about. If unsure, add a "${QUESTION_ROLE}" node asking about it instead of guessing.
- For medical, health or legal content, set "caveat" to a short note such as "Check with a qualified professional."
- No orphans, no duplicate nodes, no edge from a node to itself.`;

const LEVEL_HINT: Record<UserLevel, string> = {
  school: "school student: simple everyday words, short labels, explain terms in notes",
  college: "college student: standard textbook terms",
  professional: "professional: precise expert terms",
};

const MODE_HINT: Record<BoardMode, string> = {
  study: "learning and revision",
  teaching: "explaining to a class",
  research: "research",
  team: "working with a team",
  tech: "software / tech",
  business: "business",
  design: "design",
  personal: "personal planning",
};

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  hi: "Hindi (Devanagari script)",
  "hi-latn": "Hinglish (Hindi in Latin script)",
  bn: "Bengali",
  ta: "Tamil",
  te: "Telugu",
  mr: "Marathi",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
  pa: "Punjabi",
  ur: "Urdu",
};

export function languageName(tag: string): string {
  return LANGUAGE_NAMES[tag.toLowerCase()] ?? LANGUAGE_NAMES[tag.toLowerCase().split("-")[0]!] ?? tag;
}

export interface ContextBlockOptions {
  kind?: DiagramKind;
  boardSummary?: string;
}

export function buildContextBlock(ctx: AgentContext, opts: ContextBlockOptions = {}): string {
  const lines = [
    `mode: ${ctx.mode} (${MODE_HINT[ctx.mode]})`,
    `field: ${ctx.field?.trim() || "not given (infer it from the request)"}`,
    `level: ${LEVEL_HINT[ctx.level]}`,
    ctx.language.toLowerCase() === "en"
      ? "language: English"
      : `language: write the title, every label, note and group name in ${languageName(ctx.language)}; keep standard symbols and abbreviations (e.g. NADH, CO₂, API) as they are; ids stay ASCII`,
    `kind: ${opts.kind ? `${opts.kind} (the user chose it)` : "choose the best one"}`,
  ];
  const summary = opts.boardSummary?.trim();
  if (summary) lines.push(`already on the board: ${summary.slice(0, 600)}`);
  return `<context>\n${lines.join("\n")}\n</context>`;
}

export function buildDiagramUserMessage(
  prompt: string,
  ctx: AgentContext,
  opts: ContextBlockOptions & { quality?: "fast" | "detailed"; formatHint?: string; attachmentNames?: readonly string[] } = {},
): string {
  const parts = [buildContextBlock(ctx, opts), "", `<request>\n${prompt.trim()}\n</request>`];
  if (opts.attachmentNames?.length) {
    parts.push("", `The user attached: ${opts.attachmentNames.join(", ")}. Base the diagram on their content; the request says what to make of it.`);
  }
  if (opts.formatHint) parts.push("", `<format>\n${opts.formatHint}\n</format>`);
  if (opts.quality === "detailed") parts.push("", "Prefer completeness: cover every standard part, with notes where they help.");
  return parts.join("\n");
}

export function buildRepairMessage(detail: string): string {
  return `Your previous answer could not be used: ${detail}\nReturn the corrected JSON only, matching the schema exactly.`;
}

/**
 * JSON Schema for the model's structured output (Gemini `responseJsonSchema`).
 * Lengths and counts are enforced by repair, not here: the model is never forced
 * to truncate mid-word, and array bounds (minItems/maxItems) make Gemini reject
 * the schema with "too many states for serving". When the user forces a kind,
 * kind and roles are narrowed.
 */
export function diagramResponseJsonSchema(kind?: DiagramKind): Record<string, unknown> {
  const str = { type: "string" };
  const roleEnum = kind ? [...rolesForKind(kind)] : undefined;
  return {
    type: "object",
    properties: {
      kind: { type: "string", enum: kind ? [kind] : [...DIAGRAM_KINDS] },
      title: str,
      groups: {
        type: "array",
        items: { type: "object", properties: { id: str, label: str }, required: ["id", "label"] },
      },
      nodes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: str,
            label: str,
            role: roleEnum ? { type: "string", enum: roleEnum } : str,
            group: str,
            note: str,
            order: { type: "integer" },
            date: str,
            fields: { type: "array", items: str },
          },
          required: ["id", "label", "role"],
        },
      },
      edges: {
        type: "array",
        items: {
          type: "object",
          properties: {
            from: str,
            to: str,
            label: str,
            style: { type: "string", enum: [...EDGE_STYLES] },
            order: { type: "integer" },
          },
          required: ["from", "to"],
        },
      },
      caveat: str,
      axes: { type: "object", properties: { x: str, y: str }, required: ["x", "y"] },
    },
    required: ["kind", "title", "nodes", "edges"],
  };
}

/** Converts the JSON Schema above to Gemini's older OpenAPI `responseSchema` dialect (fallback). */
export function toOpenApiSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(toOpenApiSchema);
  if (!schema || typeof schema !== "object") return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (k === "type" && typeof v === "string") out.type = v.toUpperCase();
    else if (k === "properties" && v && typeof v === "object") {
      out.properties = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, toOpenApiSchema(pv)]));
      out.propertyOrdering = Object.keys(v as Record<string, unknown>);
    } else out[k] = toOpenApiSchema(v);
  }
  return out;
}
