/**
 * Makes whatever the model returned safe to lay out. Pure; every fix is
 * logged in `repairs` so evals and tests can see what the model got wrong.
 */
import { z } from "zod";
import {
  DIAGRAM_KIND_SPECS,
  DIAGRAM_KINDS,
  DIAGRAM_LIMITS,
  QUESTION_ROLE,
  diagramModelOutputSchema,
  diagramSchema,
  rolesForKind,
  type Diagram,
  type DiagramEdge,
  type DiagramGroup,
  type DiagramKind,
  type DiagramNode,
  type DiagramModelOutput,
  type EdgeStyle,
} from "@sketchdoc/core/diagram";

export class DiagramParseError extends Error {
  constructor(
    message: string,
    /** Short, model-readable description of what was wrong (sent back on the retry). */
    readonly detail: string,
  ) {
    super(message);
    this.name = "DiagramParseError";
  }
}

export interface RepairResult {
  diagram: Diagram;
  repairs: string[];
}

const L = DIAGRAM_LIMITS;

export function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("; ");
}

/** Parses JSON text, tolerating a ```json fence. */
export function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = fence ? fence[1]!.trim() : trimmed;
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new DiagramParseError("The AI returned invalid JSON.", `Invalid JSON: ${(err as Error).message}`);
  }
}

/** Cuts text to at most `maxChars` (on a word boundary when possible) and `maxWords`. */
export function clampText(text: string, maxChars: number, maxWords = Infinity): string {
  let words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length > maxWords) words = words.slice(0, maxWords);
  let out = words.join(" ");
  if ([...out].length <= maxChars) return out;
  out = [...out].slice(0, maxChars).join("");
  const lastSpace = out.lastIndexOf(" ");
  if (lastSpace > maxChars * 0.5) out = out.slice(0, lastSpace);
  return out.replace(/[\s\-–—,;:/(]+$/, "");
}

/* ------------------------------------------------------------------------- */
/* Kind and role normalisation                                               */
/* ------------------------------------------------------------------------- */

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const KIND_ALIASES: Record<string, DiagramKind> = {
  flow: "flowchart",
  decisiontree: "flowchart",
  steps: "process",
  procedure: "process",
  linear: "process",
  linearprocess: "process",
  stages: "process",
  processcycle: "cycle",
  loop: "cycle",
  lifecycle: "cycle",
  mindmap: "mindMap",
  conceptmap: "conceptMap",
  tree: "hierarchy",
  orgchart: "hierarchy",
  taxonomy: "hierarchy",
  classification: "hierarchy",
  swot: "matrix",
  "2x2": "matrix",
  quadrant: "matrix",
  comparison: "matrix",
  comparisonmatrix: "matrix",
  proscons: "matrix",
  table: "matrix",
  customerjourney: "journey",
  userjourney: "journey",
  journeymap: "journey",
  labeled: "labelled",
  labelleddiagram: "labelled",
  labeleddiagram: "labelled",
  causeandeffect: "causeEffect",
  causeeffect: "causeEffect",
  fishbone: "causeEffect",
  ishikawa: "causeEffect",
  argument: "argumentMap",
  argumentmap: "argumentMap",
  systemdesign: "architecture",
  system: "architecture",
  erd: "er",
  entityrelationship: "er",
  datamodel: "er",
  sequencediagram: "sequence",
};

export function normalizeKind(raw: string | undefined): DiagramKind | null {
  if (!raw) return null;
  const direct = DIAGRAM_KINDS.find((k) => k === raw || k.toLowerCase() === raw.toLowerCase());
  if (direct) return direct;
  const s = squash(raw);
  const byKind = DIAGRAM_KINDS.find((k) => k.toLowerCase() === s);
  return byKind ?? KIND_ALIASES[s] ?? null;
}

const ROLE_SYNONYMS: Record<string, readonly string[]> = {
  db: ["database"],
  datastore: ["database"],
  storage: ["database"],
  table: ["entity", "database"],
  api: ["gateway", "service"],
  apigateway: ["gateway"],
  loadbalancer: ["gateway"],
  lb: ["gateway"],
  cdn: ["gateway", "external"],
  edge: ["gateway"],
  user: ["client", "actor"],
  browser: ["client", "system"],
  app: ["client", "system"],
  person: ["actor"],
  participant: ["system"],
  messagequeue: ["queue"],
  stream: ["queue"],
  job: ["worker"],
  thirdparty: ["external"],
  process: ["step"],
  stage: ["step", "action"],
  phase: ["step", "period"],
  task: ["step", "action", "event"],
  activity: ["action", "step", "event"],
  begin: ["start"],
  finish: ["end"],
  stop: ["end"],
  question: [QUESTION_ROLE],
  choice: ["decision"],
  data: ["io", "input"],
  reactant: ["input"],
  product: ["output"],
  catalyst: ["enzyme"],
  center: ["centre"],
  central: ["centre", "main"],
  topic: ["centre", "main", "root"],
  subtopic: ["branch", "concept"],
  detail: ["idea", "example", "subcause"],
  root: ["root", "centre", "main", "claim"],
  child: ["unit", "member"],
  leaf: ["member"],
  strengths: ["strength"],
  weaknesses: ["weakness"],
  opportunities: ["opportunity"],
  threats: ["threat"],
  advantage: ["pro"],
  disadvantage: ["con"],
  painpoint: ["pain"],
  emotion: ["thought"],
  feeling: ["thought"],
  channel: ["touchpoint"],
  problem: ["effect"],
  outcome: ["effect", "output"],
  factor: ["cause"],
  contention: ["claim"],
  premise: ["reason"],
  support: ["reason", "evidence"],
  counter: ["objection"],
  counterargument: ["objection"],
  date: ["event"],
  deadline: ["milestone"],
};

function normalizeRole(raw: string | undefined, kind: DiagramKind): string | null {
  if (!raw) return null;
  const allowed = new Set(rolesForKind(kind));
  const lower = raw.trim().toLowerCase();
  if (allowed.has(lower)) return lower;
  const s = squash(raw);
  if (allowed.has(s)) return s;
  for (const c of ROLE_SYNONYMS[s] ?? []) if (allowed.has(c)) return c;
  if (s.endsWith("s") && allowed.has(s.slice(0, -1))) return s.slice(0, -1);
  return null;
}

function slug(raw: string, fallback: string): string {
  const s = raw
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return s || fallback;
}

function normalizeStyle(raw: string | null | undefined): EdgeStyle {
  const s = squash(raw ?? "");
  if (["dashed", "async", "dotted", "optional", "weak"].includes(s)) return "dashed";
  if (["bidirectional", "both", "twoway", "mutual"].includes(s)) return "bidirectional";
  return "normal";
}

const SWOT: ReadonlyArray<{ role: string; id: string; label: string }> = [
  { role: "strength", id: "strengths", label: "Strengths" },
  { role: "weakness", id: "weaknesses", label: "Weaknesses" },
  { role: "opportunity", id: "opportunities", label: "Opportunities" },
  { role: "threat", id: "threats", label: "Threats" },
];

const TREE_ROOT: Partial<Record<DiagramKind, string>> = {
  hierarchy: "root",
  mindMap: "centre",
  argumentMap: "claim",
  conceptMap: "main",
};

/* ------------------------------------------------------------------------- */
/* Repair                                                                     */
/* ------------------------------------------------------------------------- */

type Note = (msg: string) => void;

function readKind(raw: string | undefined, forcedKind: DiagramKind | undefined, note: Note): DiagramKind {
  const modelKind = normalizeKind(raw);
  if (forcedKind) {
    if (modelKind && modelKind !== forcedKind) note(`kind: model said ${raw}, user asked for ${forcedKind}`);
    return forcedKind;
  }
  if (modelKind) {
    if (raw !== modelKind) note(`kind: "${raw}" read as ${modelKind}`);
    return modelKind;
  }
  note(`kind: unknown "${raw ?? ""}", used flowchart`);
  return "flowchart";
}

interface ReadGroups {
  groups: DiagramGroup[];
  groupIdMap: Map<string, string>;
}

function readGroups(input: DiagramModelOutput["groups"], kind: DiagramKind, note: Note): ReadGroups {
  const groups: DiagramGroup[] = [];
  const groupIdMap = new Map<string, string>();
  if (DIAGRAM_KIND_SPECS[kind].groups === "none") {
    if ((input ?? []).length > 0) note(`groups: ${kind} has no groups, dropped`);
    return { groups, groupIdMap };
  }
  const used = new Set<string>();
  for (const [i, g] of (input ?? []).entries()) {
    if (groupIdMap.has(g.id)) {
      note(`group ${g.id}: duplicate dropped`);
      continue;
    }
    let id = slug(g.id, `g${i}`);
    while (used.has(id)) id = `${id}-${i}`;
    used.add(id);
    groupIdMap.set(g.id, id);
    groups.push({ id, label: clampText(g.label ?? g.id, L.groupLabelChars, 4) || id });
  }
  return { groups, groupIdMap };
}

function readNodes(input: DiagramModelOutput["nodes"], kind: DiagramKind, { groups, groupIdMap }: ReadGroups, note: Note) {
  const spec = DIAGRAM_KIND_SPECS[kind];
  const groupByLabel = new Map(groups.map((g) => [squash(g.label), g.id]));
  const nodeIdMap = new Map<string, string>();
  const usedIds = new Set<string>();
  const nodes: DiagramNode[] = [];
  for (const [i, n] of input.entries()) {
    if (nodeIdMap.has(n.id)) {
      note(`node ${n.id}: duplicate dropped`);
      continue;
    }
    let id = slug(n.id, `n${i}`);
    while (usedIds.has(id)) id = `${id}-${i}`;
    usedIds.add(id);
    nodeIdMap.set(n.id, id);

    const rawLabel = (n.label ?? n.id).trim();
    const label = clampText(rawLabel, L.labelChars, L.labelWords) || id;
    if (label !== rawLabel.replace(/\s+/g, " ")) note(`node ${id}: label shortened`);

    let role = normalizeRole(n.role, kind);
    if (!role) {
      role = spec.defaultRole;
      if (n.role) note(`node ${id}: role "${n.role}" → ${role}`);
    }

    let group: string | undefined;
    if (spec.groups !== "none" && n.group) {
      group = groupIdMap.get(n.group) ?? groupByLabel.get(squash(n.group));
      if (!group) {
        group = "other";
        note(`node ${id}: unknown group "${n.group}" → Other`);
      }
    }

    const out: DiagramNode = { id, label, role };
    if (group) out.group = group;
    const noteText = n.note ? clampText(n.note, L.noteChars) : "";
    if (noteText) out.note = noteText;
    if (typeof n.order === "number" && n.order >= 0) out.order = Math.min(999, n.order);
    const date = n.date ? clampText(n.date, L.dateChars) : "";
    if (date) out.date = date;
    if (n.fields && n.fields.length > 0) {
      out.fields = n.fields
        .map((f) => clampText(f, L.fieldChars))
        .filter(Boolean)
        .slice(0, L.maxFields);
      if (out.fields.length === 0) delete out.fields;
    }
    nodes.push(out);
  }
  return { nodes, nodeIdMap };
}

/** The part of a diagram that has arrived so far, cleaned the way the final one will be. */
export interface PartialDiagram {
  kind: DiagramKind;
  groups: DiagramGroup[];
  nodes: DiagramNode[];
}

/**
 * Reads the finished groups and nodes out of an answer that is still being
 * written. Ids, labels and roles match what repairDiagram gives later, unless
 * a kind-specific fix changes them. Null until the first node is complete.
 */
export function readPartialDiagram(soFar: string, opts: { kind?: DiagramKind } = {}): PartialDiagram | null {
  const closed = closeJson(soFar);
  if (!closed) return null;
  let json: unknown;
  try {
    json = JSON.parse(closed);
  } catch {
    return null; // the final parse reports broken JSON
  }
  const parsed = diagramModelOutputSchema.safeParse(json);
  if (!parsed.success || parsed.data.nodes.length === 0) return null;
  const quiet = () => {};
  const kind = readKind(parsed.data.kind, opts.kind, quiet);
  const read = readGroups(parsed.data.groups, kind, quiet);
  const { nodes } = readNodes(parsed.data.nodes, kind, read, quiet);
  return { kind, groups: read.groups, nodes: nodes.slice(0, Math.min(L.maxNodes, DIAGRAM_KIND_SPECS[kind].nodeRange[1])) };
}

/** Cuts unfinished JSON after its last finished top-level value or list item, and closes it. */
function closeJson(soFar: string): string | null {
  const start = soFar.indexOf("{");
  if (start < 0) return null;
  const stack: string[] = [];
  let inString = false;
  let safe: { end: number; closers: string } | null = null;
  for (let i = start; i < soFar.length; i++) {
    const c = soFar[i]!;
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") stack.push("}");
    else if (c === "[") stack.push("]");
    else if (c === "}" || c === "]") {
      stack.pop();
      if (stack.length === 0) return soFar.slice(start, i + 1);
      if (stack.length === 1 || (stack.length === 2 && stack[1] === "]")) safe = { end: i + 1, closers: [...stack].reverse().join("") };
    } else if (c === "," && stack.length === 1) safe = { end: i, closers: "}" };
  }
  return safe && soFar.slice(start, safe.end) + safe.closers;
}

export function repairDiagram(raw: unknown, opts: { kind?: DiagramKind } = {}): RepairResult {
  const json = typeof raw === "string" ? extractJson(raw) : raw;
  const parsed = diagramModelOutputSchema.safeParse(json);
  if (!parsed.success) {
    throw new DiagramParseError("The AI returned a diagram we couldn't read.", formatZodIssues(parsed.error));
  }
  const repairs: string[] = [];
  const diagram = repairParsed(parsed.data, opts.kind, repairs);
  const strict = diagramSchema.safeParse(diagram);
  if (!strict.success) {
    throw new DiagramParseError("The AI returned a diagram we couldn't use.", formatZodIssues(strict.error));
  }
  return { diagram: strict.data, repairs };
}

function repairParsed(input: DiagramModelOutput, forcedKind: DiagramKind | undefined, repairs: string[]): Diagram {
  const note = (msg: string) => repairs.push(msg);

  const kind = readKind(input.kind, forcedKind, note);
  const spec = DIAGRAM_KIND_SPECS[kind];
  const read = readGroups(input.groups, kind, note);
  let groups = read.groups;
  const { nodeIdMap, ...readN } = readNodes(input.nodes, kind, read, note);
  let nodes = readN.nodes;

  const maxNodes = Math.min(L.maxNodes, spec.nodeRange[1]);
  if (nodes.length > maxNodes) {
    note(`nodes: ${nodes.length} > ${maxNodes}, extra dropped`);
    nodes = nodes.slice(0, maxNodes);
  }
  const nodeIds = new Set(nodes.map((n) => n.id));

  // Edges
  let edges: DiagramEdge[] = [];
  const edgeKey = new Map<string, DiagramEdge>();
  for (const e of input.edges ?? []) {
    const from = nodeIdMap.get(e.from);
    const to = nodeIdMap.get(e.to);
    if (!from || !to || !nodeIds.has(from) || !nodeIds.has(to)) {
      note(`edge ${e.from}→${e.to}: unknown end, dropped`);
      continue;
    }
    if (from === to) {
      note(`edge ${from}→${to}: self-edge dropped`);
      continue;
    }
    if (edgeKey.has(`${from}→${to}`)) {
      note(`edge ${from}→${to}: duplicate dropped`);
      continue;
    }
    const reverse = edgeKey.get(`${to}→${from}`);
    if (reverse && kind !== "sequence") {
      reverse.style = "bidirectional";
      note(`edge ${from}→${to}: merged with its reverse`);
      continue;
    }
    const edge: DiagramEdge = { from, to, style: normalizeStyle(e.style) };
    const label = e.label ? clampText(e.label, L.edgeLabelChars) : "";
    if (label) edge.label = label;
    if (typeof e.order === "number" && e.order >= 0) edge.order = Math.min(999, e.order);
    edgeKey.set(`${from}→${to}`, edge);
    edges.push(edge);
  }

  // Kind-specific fixes
  ({ nodes, edges, groups } = applyKindFixes(kind, input, nodes, edges, groups, note));

  // Groups: drop empty ones, add "Other" if used, cap the count.
  if (spec.groups !== "none") {
    if (nodes.some((n) => n.group === "other") && !groups.some((g) => g.id === "other")) {
      groups.push({ id: "other", label: "Other" });
    }
    const keepEmpty = kind === "matrix" && isSwot(nodes, groups);
    const size = (id: string) => nodes.filter((n) => n.group === id).length;
    const before = groups.length;
    groups = groups.filter((g) => keepEmpty || size(g.id) > 0);
    if (groups.length < before) note(`groups: ${before - groups.length} empty dropped`);
    if (groups.length > L.maxGroups) {
      const keep = new Set(
        [...groups]
          .sort((a, b) => size(b.id) - size(a.id))
          .slice(0, L.maxGroups - 1)
          .map((g) => g.id),
      );
      for (const n of nodes) if (n.group && !keep.has(n.group)) n.group = "other";
      groups = groups.filter((g) => keep.has(g.id));
      if (!groups.some((g) => g.id === "other")) groups.push({ id: "other", label: "Other" });
      note("groups: too many, smallest folded into Other");
    }
    if (spec.groups === "required") {
      const fallback = groups[0]?.id ?? "main";
      if (!groups.length && nodes.length) groups.push({ id: fallback, label: clampText(input.title ?? "Items", L.groupLabelChars, 4) || "Items" });
      for (const n of nodes) {
        if (!n.group) {
          n.group = groups[0]!.id;
          note(`node ${n.id}: no group, put in ${groups[0]!.label}`);
        }
      }
    }
  } else {
    for (const n of nodes) delete n.group;
  }

  // Edge labels: keep at most the kind's cap.
  let labelled = 0;
  for (const e of edges) {
    if (!e.label) continue;
    if (labelled >= DIAGRAM_KIND_SPECS[kind].edgeLabelCap) {
      delete e.label;
      note(`edge ${e.from}→${e.to}: label dropped (cap)`);
    } else labelled += 1;
  }
  if (edges.length > L.maxEdges) {
    note(`edges: ${edges.length} > ${L.maxEdges}, extra dropped`);
    edges = edges.slice(0, L.maxEdges);
  }

  if (nodes.length < L.minNodes) {
    throw new DiagramParseError(
      "The AI returned too few items to draw.",
      `Only ${nodes.length} nodes; return at least ${Math.max(L.minNodes, spec.nodeRange[0])}.`,
    );
  }

  const diagram: Diagram = {
    kind,
    title: clampText(input.title ?? "", L.titleChars) || "Diagram",
    groups,
    nodes,
    edges,
  };
  const caveat = input.caveat ? clampText(input.caveat, L.caveatChars) : "";
  if (caveat) diagram.caveat = caveat;
  if (kind === "matrix" && input.axes?.x && input.axes?.y) {
    diagram.axes = { x: clampText(input.axes.x, L.axisChars), y: clampText(input.axes.y, L.axisChars) };
  }
  return diagram;
}

function isSwot(nodes: DiagramNode[], groups: DiagramGroup[]): boolean {
  const roles = new Set(nodes.map((n) => n.role));
  if (SWOT.some((s) => roles.has(s.role))) return true;
  const labels = new Set(groups.map((g) => squash(g.label)));
  return SWOT.filter((s) => labels.has(squash(s.label))).length >= 3;
}

interface Parts {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  groups: DiagramGroup[];
}

function sortByOrder(nodes: DiagramNode[]): DiagramNode[] {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  return [...nodes].sort((a, b) => (a.order ?? index.get(a.id)!) - (b.order ?? index.get(b.id)!) || index.get(a.id)! - index.get(b.id)!);
}

/** Order of `ids` along `edges` (topological, model order breaks ties). */
function flowOrder(ids: string[], edges: DiagramEdge[]): string[] {
  const set = new Set(ids);
  const indeg = new Map(ids.map((id) => [id, 0]));
  const inner = edges.filter((e) => set.has(e.from) && set.has(e.to));
  for (const e of inner) indeg.set(e.to, indeg.get(e.to)! + 1);
  const out: string[] = [];
  const done = new Set<string>();
  while (out.length < ids.length) {
    let next = ids.find((id) => !done.has(id) && indeg.get(id) === 0);
    if (!next) next = ids.find((id) => !done.has(id))!;
    done.add(next);
    out.push(next);
    for (const e of inner) if (e.from === next) indeg.set(e.to, indeg.get(e.to)! - 1);
  }
  return out;
}

function applyKindFixes(
  kind: DiagramKind,
  input: DiagramModelOutput,
  nodes: DiagramNode[],
  edges: DiagramEdge[],
  groups: DiagramGroup[],
  note: (m: string) => void,
): Parts {
  const byId = new Map(nodes.map((n) => [n.id, n]));

  if (kind === "process" || kind === "cycle" || kind === "timeline" || kind === "labelled" || kind === "sequence") {
    // Fill `order` for every node that the layout sequences.
    const hasOrder = nodes.some((n) => n.order !== undefined);
    const seq = hasOrder ? sortByOrder(nodes).map((n) => n.id) : flowOrder(nodes.map((n) => n.id), edges);
    seq.forEach((id, i) => {
      byId.get(id)!.order = i;
    });
    nodes = seq.map((id) => byId.get(id)!);
  }

  if (kind === "process") {
    // A linear chain of steps in order; inputs/outputs hang off one step each.
    let chain = nodes.filter((n) => n.role === "step" || n.role === "condition");
    if (chain.length < 2) {
      for (const n of nodes) if (n.role !== QUESTION_ROLE) n.role = "step";
      chain = nodes.filter((n) => n.role === "step");
    }
    const chainIds = new Set(chain.map((n) => n.id));
    const kept = new Map(edges.filter((e) => chainIds.has(e.from) && chainIds.has(e.to)).map((e) => [`${e.from}→${e.to}`, e]));
    const rebuilt: DiagramEdge[] = [];
    for (let i = 0; i + 1 < chain.length; i++) {
      const a = chain[i]!.id;
      const b = chain[i + 1]!.id;
      const old = kept.get(`${a}→${b}`);
      rebuilt.push(old ?? { from: a, to: b, style: "normal" });
    }
    if (kept.size !== rebuilt.filter((e) => kept.get(`${e.from}→${e.to}`) === e).length || kept.size !== rebuilt.length) {
      note("process: steps chained in order");
    }
    const satellites: DiagramEdge[] = [];
    for (const n of nodes.filter((x) => !chainIds.has(x.id))) {
      const own = edges.find((e) => (e.from === n.id && chainIds.has(e.to)) || (e.to === n.id && chainIds.has(e.from)));
      if (own) satellites.push(own);
      else {
        const step = chain[Math.min(chain.length - 1, n.order !== undefined ? Math.max(0, chain.findIndex((c) => (c.order ?? 0) >= n.order!)) : 0)]!;
        satellites.push(n.role === "output" ? { from: step.id, to: n.id, style: "normal" } : { from: n.id, to: step.id, style: "normal" });
        note(`process: ${n.id} attached to ${step.id}`);
      }
    }
    edges = [...rebuilt, ...satellites];
    nodes = [...chain, ...nodes.filter((x) => !chainIds.has(x.id))];
  }

  if (kind === "cycle") {
    const steps = nodes.filter((n) => n.role === "step");
    if (steps.length < 3) {
      for (const n of nodes) if (n.role !== QUESTION_ROLE) n.role = "step";
      note("cycle: fewer than 3 steps, every node made a step");
    }
    const ring = nodes.filter((n) => n.role === "step");
    const ringIds = new Set(ring.map((n) => n.id));
    // Keep step→step edges only on the ring, in order.
    const before = edges.length;
    edges = edges.filter((e) => !(ringIds.has(e.from) && ringIds.has(e.to)));
    const removed = before - edges.length;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const old = input.edges?.find((e) => slug(e.from, "") === a.id && slug(e.to, "") === b.id && e.label);
      edges.push({ from: a.id, to: b.id, style: "normal", ...(old?.label ? { label: clampText(old.label, L.edgeLabelChars) } : {}) });
    }
    if (removed !== ring.length) note("cycle: ring rebuilt from step order");
    // Satellites (input / output / enzyme) attach to exactly one step.
    for (const s of nodes.filter((n) => !ringIds.has(n.id))) {
      const own = edges.filter((e) => e.from === s.id || e.to === s.id);
      if (own.length > 1) {
        edges = edges.filter((e) => !(own.slice(1) as DiagramEdge[]).includes(e));
        note(`cycle: ${s.id} kept one link`);
      }
      if (own.length === 0) {
        const step = ring[Math.min(ring.length - 1, Math.max(0, (s.order ?? 0) % ring.length))]!;
        edges.push(
          s.role === "output"
            ? { from: step.id, to: s.id, style: "normal" }
            : { from: s.id, to: step.id, style: s.role === "enzyme" ? "dashed" : "normal" },
        );
        note(`cycle: ${s.id} attached to ${step.id}`);
      }
    }
  }

  const rootRole = TREE_ROOT[kind];
  if (rootRole && kind !== "conceptMap") {
    // A tree: one root, one parent per node; extra links become dashed cross-links.
    const incoming = new Map(nodes.map((n) => [n.id, 0]));
    for (const e of edges) incoming.set(e.to, incoming.get(e.to)! + 1);
    const outgoing = (id: string) => edges.filter((e) => e.from === id).length;
    const root =
      nodes.find((n) => n.role === rootRole) ??
      [...nodes].filter((n) => incoming.get(n.id) === 0).sort((a, b) => outgoing(b.id) - outgoing(a.id))[0] ??
      nodes[0]!;
    if (root.role !== rootRole) {
      note(`tree: ${root.id} made the ${rootRole}`);
      root.role = rootRole;
    }
    for (const n of nodes) {
      if (n !== root && n.role === rootRole) {
        n.role = DIAGRAM_KIND_SPECS[kind].defaultRole === rootRole ? "branch" : DIAGRAM_KIND_SPECS[kind].defaultRole;
        note(`tree: second ${rootRole} ${n.id} demoted`);
      }
    }
    // BFS from the root (hierarchy: along edge direction only; others: either way).
    const parent = new Map<string, string>();
    const treeEdges = new Set<DiagramEdge>();
    const queue = [root.id];
    const seen = new Set([root.id]);
    while (queue.length) {
      const cur = queue.shift()!;
      for (const e of edges) {
        const other = e.from === cur ? e.to : e.to === cur && kind !== "hierarchy" ? e.from : null;
        if (!other || seen.has(other)) continue;
        seen.add(other);
        parent.set(other, cur);
        treeEdges.add(e);
        if (e.from !== cur) {
          // Point tree edges away from the root.
          e.from = cur;
          e.to = other;
        }
        queue.push(other);
      }
    }
    for (const e of edges) {
      if (!treeEdges.has(e) && e.style !== "dashed") {
        e.style = "dashed";
        note(`tree: ${e.from}→${e.to} is a cross-link`);
      }
    }
    for (const n of nodes) {
      if (!seen.has(n.id)) {
        const e: DiagramEdge = { from: root.id, to: n.id, style: "normal" };
        edges.push(e);
        parent.set(n.id, root.id);
        note(`tree: ${n.id} was unattached, linked to the root`);
      }
    }
    if (kind === "mindMap") {
      const before = edges.length;
      edges = edges.filter((e) => treeEdges.has(e) || parent.get(e.to) === e.from);
      if (edges.length < before) note(`mind map: ${before - edges.length} cross-links dropped`);
      for (const n of nodes) if (parent.get(n.id) === root.id && n.role !== QUESTION_ROLE) n.role = "branch";
    }
    // Root first.
    nodes = [root, ...nodes.filter((n) => n !== root)];
  }

  if (kind === "matrix" && isSwot(nodes, groups)) {
    const byLabel = new Map(groups.map((g) => [squash(g.label), g]));
    const ids = new Map<string, string>();
    for (const s of SWOT) {
      const existing = byLabel.get(squash(s.label)) ?? byLabel.get(squash(s.role));
      if (existing) ids.set(s.role, existing.id);
      else {
        groups.push({ id: s.id, label: s.label });
        ids.set(s.role, s.id);
        note(`swot: added the ${s.label} box`);
      }
    }
    const groupRole = new Map([...ids].map(([role, id]) => [id, role]));
    for (const n of nodes) {
      const quadrant = ids.get(n.role);
      if (quadrant && n.group !== quadrant) n.group = quadrant;
      else if (!quadrant && n.group && groupRole.has(n.group) && n.role !== QUESTION_ROLE) n.role = groupRole.get(n.group)!;
    }
    // SWOT order.
    const order = SWOT.map((s) => ids.get(s.role)!);
    groups = [...order.map((id) => groups.find((g) => g.id === id)!), ...groups.filter((g) => !order.includes(g.id))];
  }

  if (kind === "matrix") {
    // Pros/cons without groups: one column each.
    if (!groups.length && nodes.some((n) => n.role === "pro" || n.role === "con")) {
      groups.push({ id: "pros", label: "Pros" }, { id: "cons", label: "Cons" });
      for (const n of nodes) n.group = n.role === "con" ? "cons" : "pros";
      note("matrix: pros and cons split into columns");
    }
    edges = dropAllEdges(edges, "matrix", note);
  }

  if (kind === "journey" || kind === "labelled") {
    edges = dropAllEdges(edges, kind, note);
  }

  if (kind === "causeEffect") {
    let effects = nodes.filter((n) => n.role === "effect");
    if (effects.length === 0) {
      const id = byId.has("effect") ? "effect-main" : "effect";
      const effect: DiagramNode = { id, label: clampText(input.title ?? "Effect", L.labelChars, L.labelWords) || "Effect", role: "effect" };
      nodes = [effect, ...nodes];
      effects = [effect];
      note("cause-effect: added the effect from the title");
    }
    for (const extra of effects.slice(1)) {
      extra.role = "cause";
      note(`cause-effect: second effect ${extra.id} made a cause`);
    }
    const effect = effects[0]!;
    delete effect.group;
    for (const n of nodes) if (n !== effect && n.role === "effect") n.role = "cause";
    // Edges are implicit (bones); keep none.
    edges = dropAllEdges(edges, kind, note);
    nodes = [effect, ...nodes.filter((n) => n !== effect)];
  }

  if (kind === "timeline") edges = dropAllEdges(edges, kind, note);

  if (kind === "sequence") {
    const hasOrder = edges.some((e) => e.order !== undefined);
    const ordered = hasOrder
      ? [...edges].sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
      : edges;
    edges = ordered.map((e, i) => ({ ...e, style: e.style === "bidirectional" ? "normal" : e.style, order: i }));
  }

  if (kind === "er" || kind === "architecture" || kind === "flowchart" || kind === "conceptMap" || kind === "argumentMap" || kind === "hierarchy") {
    // Orphans: these kinds read as a graph; an unlinked card is almost always a mistake.
    const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
    const orphans = nodes.filter((n) => !linked.has(n.id) && n.role !== QUESTION_ROLE);
    if (orphans.length && edges.length) note(`orphans: ${orphans.map((o) => o.id).join(", ")} have no links`);
  }

  return { nodes, edges, groups };
}

function dropAllEdges(edges: DiagramEdge[], kind: string, note: (m: string) => void): DiagramEdge[] {
  if (edges.length) note(`${kind}: links are drawn by the layout, ${edges.length} dropped`);
  return [];
}
