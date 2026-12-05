import {
  aiNodeShapeSchema,
  type AIEdge,
  type AIGroup,
  type AINode,
} from "./schema";

export type GraphValidationIssueSeverity = "error" | "warning";

export interface GraphValidationIssue {
  severity: GraphValidationIssueSeverity;
  code:
    | "DUPLICATE_NODE_ID"
    | "AMBIGUOUS_DUPLICATE_LABEL"
    | "EMPTY_LABEL"
    | "INVALID_NODE_TYPE"
    | "DUPLICATE_EDGE_ID"
    | "MISSING_ENDPOINT"
    | "SELF_LOOP"
    | "DUPLICATE_EDGE"
    | "EXCESSIVE_COMPLEXITY";
  message: string;
  ids: string[];
}

export interface ValidatedGraph {
  valid: boolean;
  nodes: AINode[];
  edges: AIEdge[];
  groups: AIGroup[];
  issues: GraphValidationIssue[];
  ambiguousLabels: string[];
}

export const MAX_GRAPH_NODES = 60;
export const MAX_GRAPH_EDGES = 120;

export function validateAndNormalizeGraph(
  rawNodes: readonly AINode[],
  rawEdges: readonly AIEdge[],
  rawGroups: readonly AIGroup[] = [],
): ValidatedGraph {
  const issues: GraphValidationIssue[] = [];
  const nodes: AINode[] = [];
  const seenNodeIds = new Set<string>();
  const labelCounts = new Map<string, number>();

  if (rawNodes.length > MAX_GRAPH_NODES || rawEdges.length > MAX_GRAPH_EDGES) {
    issues.push({
      severity: "warning",
      code: "EXCESSIVE_COMPLEXITY",
      message: `Graph has ${rawNodes.length} nodes and ${rawEdges.length} edges (recommended <= ${MAX_GRAPH_NODES} nodes, ${MAX_GRAPH_EDGES} edges).`,
      ids: [],
    });
  }

  for (const raw of rawNodes.slice(0, MAX_GRAPH_NODES)) {
    const id = raw.id?.trim();
    const label = raw.label?.trim();
    if (!id) continue;

    if (!label) {
      issues.push({
        severity: "error",
        code: "EMPTY_LABEL",
        message: `Node "${id}" has an empty label.`,
        ids: [id],
      });
      continue;
    }

    if (seenNodeIds.has(id)) {
      issues.push({
        severity: "error",
        code: "DUPLICATE_NODE_ID",
        message: `Duplicate node ID "${id}" skipped to preserve graph integrity.`,
        ids: [id],
      });
      continue;
    }

    const shapeParsed = aiNodeShapeSchema.safeParse(raw.shape ?? "rectangle");
    if (!shapeParsed.success) {
      issues.push({
        severity: "error",
        code: "INVALID_NODE_TYPE",
        message: `Node "${id}" has invalid shape "${String(raw.shape)}".`,
        ids: [id],
      });
      continue;
    }

    seenNodeIds.add(id);
    const normLabel = label.toLowerCase();
    labelCounts.set(normLabel, (labelCounts.get(normLabel) ?? 0) + 1);

    nodes.push({
      ...raw,
      id,
      label,
      description: raw.description?.trim() || undefined,
      shape: shapeParsed.data,
    });
  }

  // Preserve distinct instances for duplicate labels, but surface ambiguity warning
  const ambiguousLabels: string[] = [];
  for (const [normLabel, count] of labelCounts.entries()) {
    if (count > 1) {
      ambiguousLabels.push(normLabel);
      const matchingIds = nodes
        .filter((n) => n.label.toLowerCase() === normLabel)
        .map((n) => n.id);
      issues.push({
        severity: "warning",
        code: "AMBIGUOUS_DUPLICATE_LABEL",
        message: `Multiple distinct nodes share label "${normLabel}" (${matchingIds.join(", ")}); preserving separate instances.`,
        ids: matchingIds,
      });
    }
  }

  const edges: AIEdge[] = [];
  const seenEdgeIds = new Set<string>();
  const seenRelationships = new Set<string>();

  rawEdges.slice(0, MAX_GRAPH_EDGES).forEach((raw, idx) => {
    const from = raw.from?.trim();
    const to = raw.to?.trim();
    if (!from || !to || !seenNodeIds.has(from) || !seenNodeIds.has(to)) {
      issues.push({
        severity: "error",
        code: "MISSING_ENDPOINT",
        message: `Edge "${raw.id ?? `${from}->${to}`}" references missing endpoint(s): ${from} -> ${to}.`,
        ids: [raw.id ?? `${from}->${to}`],
      });
      return;
    }

    if (from === to) {
      issues.push({
        severity: "error",
        code: "SELF_LOOP",
        message: `Self-referencing edge on "${from}" rejected.`,
        ids: [from],
      });
      return;
    }

    const normLabel = raw.label?.trim().toLowerCase() ?? "";
    const relKey = `${from}->${to}::${normLabel}`;
    if (seenRelationships.has(relKey)) {
      issues.push({
        severity: "warning",
        code: "DUPLICATE_EDGE",
        message: `Duplicate relationship "${from} -> ${to}"${normLabel ? ` (${normLabel})` : ""} skipped.`,
        ids: [from, to],
      });
      return;
    }
    seenRelationships.add(relKey);

    let edgeId = raw.id?.trim() || `e_${from}_${to}_${idx}`;
    if (seenEdgeIds.has(edgeId)) {
      issues.push({
        severity: "warning",
        code: "DUPLICATE_EDGE_ID",
        message: `Duplicate edge ID "${edgeId}" disambiguated.`,
        ids: [edgeId],
      });
      edgeId = `${edgeId}_${idx}`;
    }
    seenEdgeIds.add(edgeId);

    edges.push({
      ...raw,
      id: edgeId,
      from,
      to,
      label: raw.label?.trim() || undefined,
    });
  });

  // Validate groups (keep only groups that exist and have unique IDs)
  const groups: AIGroup[] = [];
  const seenGroupIds = new Set<string>();
  for (const g of rawGroups) {
    const gid = g.id?.trim();
    const glabel = g.label?.trim();
    if (!gid || !glabel || seenGroupIds.has(gid)) continue;
    seenGroupIds.add(gid);
    groups.push({ ...g, id: gid, label: glabel });
  }

  const hasFatalError = issues.some((i) => i.severity === "error");
  return {
    valid: !hasFatalError,
    nodes,
    edges,
    groups,
    issues,
    ambiguousLabels,
  };
}
