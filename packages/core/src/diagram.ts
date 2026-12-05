/**
 * The diagram data model (§7). The model decides WHAT is in a diagram; the
 * layout engine in @sketchdoc/ai decides WHERE things go. No coordinates here.
 *
 * `DIAGRAM_KIND_SPECS` is the single registry for kinds: the prompt, the
 * repair step and the model's response schema are all generated from it.
 */
import { z } from "zod";

export const DIAGRAM_KINDS = [
  "flowchart",
  "process",
  "cycle",
  "mindMap",
  "conceptMap",
  "timeline",
  "hierarchy",
  "matrix",
  "journey",
  "labelled",
  "causeEffect",
  "argumentMap",
  "architecture",
  "er",
  "sequence",
] as const;
export const diagramKindSchema = z.enum(DIAGRAM_KINDS);
export type DiagramKind = z.infer<typeof diagramKindSchema>;

export const EDGE_STYLES = ["normal", "dashed", "bidirectional"] as const;
export const edgeStyleSchema = z.enum(EDGE_STYLES);
export type EdgeStyle = z.infer<typeof edgeStyleSchema>;

export const DIAGRAM_LIMITS = {
  maxGroups: 6,
  minNodes: 3,
  maxNodes: 20,
  maxEdges: 40,
  labelChars: 28,
  labelWords: 4,
  noteChars: 60,
  edgeLabelChars: 18,
  defaultEdgeLabels: 5,
  maxFields: 8,
  fieldChars: 32,
  caveatChars: 100,
  titleChars: 80,
  groupLabelChars: 28,
  dateChars: 32,
  axisChars: 24,
} as const;

/** Every kind also allows this role: a card asking instead of guessing (§6). */
export const QUESTION_ROLE = "question";

export interface DiagramKindSpec {
  kind: DiagramKind;
  /** Plain-language name for pickers (§3 naming). */
  label: string;
  /** One line for the model: when experts in a field draw this kind. */
  whenToUse: string;
  /** Roles a node may have (QUESTION_ROLE is always allowed too). */
  roles: readonly string[];
  defaultRole: string;
  /** What groups mean for this kind, or "none". */
  groups: "none" | "optional" | "required";
  groupMeaning?: string;
  /** How many edges may carry a label. */
  edgeLabelCap: number;
  /** Whether nodes are linked by edges. "implicit": the layout draws them (e.g. from order). */
  edges: "required" | "optional" | "implicit";
  nodeRange: readonly [number, number];
  /** Extra node fields this kind uses. */
  uses?: ReadonlyArray<"order" | "date" | "fields" | "axes">;
}

const spec = (s: DiagramKindSpec): DiagramKindSpec => s;
const UNCAPPED = DIAGRAM_LIMITS.maxEdges;

export const DIAGRAM_KIND_SPECS: Readonly<Record<DiagramKind, DiagramKindSpec>> = {
  flowchart: spec({
    kind: "flowchart",
    label: "Flowchart",
    whenToUse: "steps with yes/no decisions or branches (clinical decisions, troubleshooting, algorithms)",
    roles: ["start", "end", "step", "decision", "io"],
    defaultRole: "step",
    groups: "optional",
    groupMeaning: "phases",
    edgeLabelCap: DIAGRAM_LIMITS.defaultEdgeLabels,
    edges: "required",
    nodeRange: [3, 16],
  }),
  process: spec({
    kind: "process",
    label: "Steps in order",
    whenToUse: "a linear sequence of stages or steps (mitosis stages, filing an application, a lab protocol)",
    roles: ["step", "input", "output", "condition"],
    defaultRole: "step",
    groups: "optional",
    groupMeaning: "phases",
    edgeLabelCap: DIAGRAM_LIMITS.defaultEdgeLabels,
    edges: "implicit",
    nodeRange: [3, 14],
    uses: ["order"],
  }),
  cycle: spec({
    kind: "cycle",
    label: "Cycle",
    whenToUse: "a process that loops back to its start (Krebs cycle, water cycle, product life cycle)",
    roles: ["step", "input", "output", "enzyme"],
    defaultRole: "step",
    groups: "none",
    edgeLabelCap: DIAGRAM_LIMITS.defaultEdgeLabels,
    edges: "implicit",
    nodeRange: [3, 20],
    uses: ["order"],
  }),
  mindMap: spec({
    kind: "mindMap",
    label: "Mind map",
    whenToUse: "one central topic broken into branches of ideas (revision, brainstorming)",
    roles: ["centre", "branch", "idea", "example"],
    defaultRole: "idea",
    groups: "optional",
    groupMeaning: "one group per main branch",
    edgeLabelCap: 0,
    edges: "required",
    nodeRange: [4, 20],
  }),
  conceptMap: spec({
    kind: "conceptMap",
    label: "Concept map",
    whenToUse: "concepts linked by labelled relationships, general to specific (science topics, literature maps)",
    roles: ["main", "concept", "example"],
    defaultRole: "concept",
    groups: "none",
    edgeLabelCap: UNCAPPED,
    edges: "required",
    nodeRange: [4, 16],
  }),
  timeline: spec({
    kind: "timeline",
    label: "Timeline",
    whenToUse: "events in time order (history, project plans, trip itineraries, case timelines)",
    roles: ["event", "milestone", "period"],
    defaultRole: "event",
    groups: "optional",
    groupMeaning: "periods or days",
    edgeLabelCap: 0,
    edges: "implicit",
    nodeRange: [3, 16],
    uses: ["order", "date"],
  }),
  hierarchy: spec({
    kind: "hierarchy",
    label: "Tree / hierarchy",
    whenToUse: "a top-down tree (org charts, taxonomy, classification)",
    roles: ["root", "unit", "member"],
    defaultRole: "unit",
    groups: "none",
    edgeLabelCap: 0,
    edges: "required",
    nodeRange: [3, 20],
  }),
  matrix: spec({
    kind: "matrix",
    label: "SWOT / 2×2 / comparison",
    whenToUse: "items sorted into fixed boxes (SWOT, 2×2 priority grid, pros and cons, comparing options)",
    roles: ["strength", "weakness", "opportunity", "threat", "pro", "con", "criterion", "item"],
    defaultRole: "item",
    groups: "required",
    groupMeaning: "the boxes: SWOT = Strengths, Weaknesses, Opportunities, Threats; 2×2 = four quadrants; comparison = one column per option",
    edgeLabelCap: 0,
    edges: "implicit",
    nodeRange: [4, 20],
    uses: ["axes", "order"],
  }),
  journey: spec({
    kind: "journey",
    label: "Journey",
    whenToUse: "what a person does, thinks and feels stage by stage (customer, patient, student journeys)",
    roles: ["action", "touchpoint", "thought", "pain", "opportunity"],
    defaultRole: "action",
    groups: "required",
    groupMeaning: "the stages, in order",
    edgeLabelCap: 0,
    edges: "implicit",
    nodeRange: [4, 20],
  }),
  labelled: spec({
    kind: "labelled",
    label: "Labelled diagram",
    whenToUse: "numbered parts of one object (parts of a cell, a flower, the heart, a machine)",
    roles: ["part"],
    defaultRole: "part",
    groups: "none",
    edgeLabelCap: 0,
    edges: "implicit",
    nodeRange: [3, 12],
    uses: ["order"],
  }),
  causeEffect: spec({
    kind: "causeEffect",
    label: "Cause and effect",
    whenToUse: "causes grouped by category leading to one effect (fishbone: history, root-cause analysis)",
    roles: ["effect", "cause", "subcause"],
    defaultRole: "cause",
    groups: "required",
    groupMeaning: "cause categories (e.g. Political, Economic, Social)",
    edgeLabelCap: 0,
    edges: "implicit",
    nodeRange: [4, 20],
  }),
  argumentMap: spec({
    kind: "argumentMap",
    label: "Argument map",
    whenToUse: "a claim with reasons, objections and evidence (law, debate, essays)",
    roles: ["claim", "reason", "objection", "evidence", "rebuttal"],
    defaultRole: "reason",
    groups: "none",
    edgeLabelCap: UNCAPPED,
    edges: "required",
    nodeRange: [3, 16],
  }),
  architecture: spec({
    kind: "architecture",
    label: "System design",
    whenToUse: "software components and how requests and data flow between them",
    roles: ["client", "gateway", "service", "database", "cache", "queue", "worker", "external"],
    defaultRole: "service",
    groups: "optional",
    groupMeaning: "layers (e.g. Clients, Edge, Services, Data)",
    edgeLabelCap: DIAGRAM_LIMITS.defaultEdgeLabels,
    edges: "required",
    nodeRange: [5, 16],
  }),
  er: spec({
    kind: "er",
    label: "Data model (ER)",
    whenToUse: "database tables, their fields and relationships",
    roles: ["entity"],
    defaultRole: "entity",
    groups: "none",
    edgeLabelCap: UNCAPPED,
    edges: "required",
    nodeRange: [3, 10],
    uses: ["fields"],
  }),
  sequence: spec({
    kind: "sequence",
    label: "Sequence of messages",
    whenToUse: "who sends what to whom, in order (API calls, a login, a hand-off between people)",
    roles: ["actor", "system", "service", "database", "external"],
    defaultRole: "system",
    groups: "none",
    edgeLabelCap: UNCAPPED,
    edges: "required",
    nodeRange: [3, 6],
    uses: ["order"],
  }),
};

export function rolesForKind(kind: DiagramKind): readonly string[] {
  return [...DIAGRAM_KIND_SPECS[kind].roles, QUESTION_ROLE];
}

const L = DIAGRAM_LIMITS;

export const diagramGroupSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(L.groupLabelChars),
});
export type DiagramGroup = z.infer<typeof diagramGroupSchema>;

export const diagramNodeSchema = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(L.labelChars),
  role: z.string().trim().min(1).max(24),
  group: z.string().trim().min(1).max(64).optional(),
  note: z.string().trim().min(1).max(L.noteChars).optional(),
  order: z.number().int().min(0).max(999).optional(),
  date: z.string().trim().min(1).max(L.dateChars).optional(),
  fields: z.array(z.string().trim().min(1).max(L.fieldChars)).max(L.maxFields).optional(),
});
export type DiagramNode = z.infer<typeof diagramNodeSchema>;

export const diagramEdgeSchema = z.object({
  from: z.string().trim().min(1).max(64),
  to: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(L.edgeLabelChars).optional(),
  style: edgeStyleSchema.default("normal"),
  order: z.number().int().min(0).max(999).optional(),
});
export type DiagramEdge = z.infer<typeof diagramEdgeSchema>;
export type DiagramEdgeInput = z.input<typeof diagramEdgeSchema>;

export const diagramAxesSchema = z.object({
  x: z.string().trim().min(1).max(L.axisChars),
  y: z.string().trim().min(1).max(L.axisChars),
});

/** Strict diagram: what every diagram looks like after repair. */
export const diagramSchema = z
  .object({
    kind: diagramKindSchema,
    title: z.string().trim().min(1).max(L.titleChars),
    groups: z.array(diagramGroupSchema).max(L.maxGroups),
    nodes: z.array(diagramNodeSchema).min(L.minNodes).max(L.maxNodes),
    edges: z.array(diagramEdgeSchema).max(L.maxEdges),
    caveat: z.string().trim().min(1).max(L.caveatChars).optional(),
    axes: diagramAxesSchema.optional(),
  })
  .superRefine((d, ctx) => {
    const roles = new Set(rolesForKind(d.kind));
    const groupIds = new Set<string>();
    d.groups.forEach((g, i) => {
      if (groupIds.has(g.id)) ctx.addIssue({ code: "custom", path: ["groups", i, "id"], message: `duplicate group id ${g.id}` });
      groupIds.add(g.id);
    });
    const nodeIds = new Set<string>();
    d.nodes.forEach((n, i) => {
      if (nodeIds.has(n.id)) ctx.addIssue({ code: "custom", path: ["nodes", i, "id"], message: `duplicate node id ${n.id}` });
      nodeIds.add(n.id);
      if (!roles.has(n.role)) {
        ctx.addIssue({ code: "custom", path: ["nodes", i, "role"], message: `role "${n.role}" is not a ${d.kind} role` });
      }
      if (n.group !== undefined && !groupIds.has(n.group)) {
        ctx.addIssue({ code: "custom", path: ["nodes", i, "group"], message: `unknown group ${n.group}` });
      }
    });
    const seen = new Set<string>();
    let labelled = 0;
    d.edges.forEach((e, i) => {
      if (!nodeIds.has(e.from) || !nodeIds.has(e.to)) {
        ctx.addIssue({ code: "custom", path: ["edges", i], message: `edge ${e.from}→${e.to} has an unknown end` });
      }
      if (e.from === e.to) ctx.addIssue({ code: "custom", path: ["edges", i], message: "self-edge" });
      const key = `${e.from}→${e.to}`;
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["edges", i], message: `duplicate edge ${key}` });
      seen.add(key);
      if (e.label) labelled += 1;
    });
    const cap = DIAGRAM_KIND_SPECS[d.kind].edgeLabelCap;
    if (labelled > cap) ctx.addIssue({ code: "custom", path: ["edges"], message: `${labelled} edge labels; at most ${cap}` });
  });
export type Diagram = z.infer<typeof diagramSchema>;
export type DiagramInput = z.input<typeof diagramSchema>;

/**
 * Lenient shape the model may return, before repair: any string kind or role,
 * no length limits, numbers given as strings accepted.
 */
const looseText = z.union([z.string(), z.number()]).transform((v) => String(v));
const looseInt = z.union([z.number(), z.string()]).transform((v, ctx) => {
  const n = typeof v === "number" ? v : Number.parseInt(v, 10);
  if (!Number.isFinite(n)) {
    ctx.addIssue({ code: "custom", message: "not a number" });
    return z.NEVER;
  }
  return Math.round(n);
});

export const diagramModelOutputSchema = z.object({
  kind: looseText.optional(),
  title: looseText.optional(),
  groups: z.array(z.looseObject({ id: looseText, label: looseText.optional() })).optional(),
  nodes: z.array(
    z.looseObject({
      id: looseText,
      label: looseText.optional(),
      role: looseText.optional(),
      group: looseText.nullable().optional(),
      note: looseText.nullable().optional(),
      order: looseInt.nullable().optional(),
      date: looseText.nullable().optional(),
      fields: z.array(looseText).nullable().optional(),
    }),
  ),
  edges: z
    .array(
      z.looseObject({
        from: looseText,
        to: looseText,
        label: looseText.nullable().optional(),
        style: looseText.nullable().optional(),
        order: looseInt.nullable().optional(),
      }),
    )
    .optional(),
  caveat: looseText.nullable().optional(),
  axes: z.looseObject({ x: looseText.optional(), y: looseText.optional() }).nullable().optional(),
});
export type DiagramModelOutput = z.infer<typeof diagramModelOutputSchema>;
