import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { TargetQuery } from "./schema";

export interface TargetCandidate {
  id: string;
  label: string;
  type: string;
}

export type TargetResolution =
  | { status: "resolved"; elements: ExcalidrawElement[] }
  | { status: "ambiguous"; candidates: TargetCandidate[]; queryLabel: string }
  | { status: "not_found"; queryLabel: string };

const COLOR_ALIASES: Record<string, string[]> = {
  red: ["#c94832", "#ef4444", "#dc2626", "#e03131", "#ff0000", "#c23a2b", "#d44627", "#fce8e1"],
  blue: ["#3b82f6", "#2563eb", "#1971c2", "#5d7189", "#e6eef5"],
  green: ["#3b7a4b", "#22c55e", "#2f9e44", "#e3f1e8"],
  yellow: ["#f59e0b", "#eab308", "#fef3c7", "#b5771c"],
  black: ["#2b2a28", "#181614", "#1e1e1e", "#000000"],
  grey: ["#77756f", "#868e96", "#6b655c"],
  gray: ["#77756f", "#868e96", "#6b655c"],
};

function normalizeLabel(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function readTextContent(el: ExcalidrawElement): string {
  const rec = el as unknown as { originalText?: string; text?: string };
  if (typeof rec.originalText === "string" && rec.originalText.trim()) {
    return normalizeLabel(rec.originalText);
  }
  if (typeof rec.text === "string" && rec.text.trim()) {
    return normalizeLabel(rec.text);
  }
  return "";
}

export function getElementDisplayLabel(
  el: ExcalidrawElement,
  allElements: readonly ExcalidrawElement[],
): string {
  if (el.type === "text") {
    const content = readTextContent(el);
    if (content) return content;
  }
  const boundText = allElements.find(
    (other) =>
      !other.isDeleted &&
      other.type === "text" &&
      (("containerId" in other && other.containerId === el.id) ||
        el.boundElements?.some((b) => b.type === "text" && b.id === other.id)) &&
      readTextContent(other).length > 0,
  );
  if (boundText) {
    return readTextContent(boundText);
  }
  return el.type;
}

function matchesElementType(el: ExcalidrawElement, t: NonNullable<TargetQuery["elementType"]>): boolean {
  if (t === "connector") return el.type === "arrow" || el.type === "line";
  if (t === "shape") return el.type === "rectangle" || el.type === "ellipse" || el.type === "diamond";
  return el.type === t;
}

/**
 * Resolves a TargetQuery against live canvas elements using actual IDs,
 * bound labels, spatial bounds, ordinals, colors, and group memberships.
 */
export function resolveTarget(
  query: TargetQuery,
  allElements: readonly ExcalidrawElement[],
  selectedIds: Record<string, boolean>,
): TargetResolution {
  const visible = allElements.filter((el) => !el.isDeleted);

  if (query.kind === "selection") {
    const sel = visible.filter((el) => selectedIds[el.id]);
    if (sel.length === 0) return { status: "not_found", queryLabel: "selected objects" };
    return { status: "resolved", elements: sel };
  }

  if (query.kind === "by_ids") {
    const idSet = new Set(query.ids ?? []);
    const matched = visible.filter((el) => idSet.has(el.id));
    if (matched.length === 0) return { status: "not_found", queryLabel: "specified objects" };
    return { status: "resolved", elements: matched };
  }

  if (query.kind === "all") {
    if (visible.length === 0) return { status: "not_found", queryLabel: "canvas objects" };
    return { status: "resolved", elements: visible };
  }

  if (query.kind === "by_type" && query.elementType) {
    const matched = visible.filter((el) => matchesElementType(el, query.elementType!));
    if (matched.length === 0) return { status: "not_found", queryLabel: query.elementType };
    return { status: "resolved", elements: matched };
  }

  if (query.kind === "by_color" && query.color) {
    const cKey = query.color.toLowerCase();
    const hexes = COLOR_ALIASES[cKey] ?? [cKey];
    const matched = visible.filter((el) => {
      const stroke = el.strokeColor?.toLowerCase() ?? "";
      const fill = el.backgroundColor?.toLowerCase() ?? "";
      const typeOk = query.elementType ? matchesElementType(el, query.elementType) : true;
      return typeOk && (hexes.includes(stroke) || hexes.includes(fill));
    });
    if (matched.length === 0) return { status: "not_found", queryLabel: `${query.color} objects` };
    return { status: "resolved", elements: matched };
  }

  if (query.kind === "by_name" && query.name) {
    const needle = normalizeLabel(query.name).toLowerCase();
    // Exclude bound text child when its parent shape is already in `visible`
    const visibleIds = new Set(visible.map((v) => v.id));
    const candidates = visible.filter((el) => {
      if (el.type === "text" && "containerId" in el && el.containerId && visibleIds.has(el.containerId)) {
        return false;
      }
      const lbl = getElementDisplayLabel(el, visible).toLowerCase();
      return lbl.includes(needle);
    });
    if (candidates.length === 0) return { status: "not_found", queryLabel: query.name };
    if (candidates.length === 1) return { status: "resolved", elements: candidates };
    // Exact match disambiguation
    const exact = candidates.filter((c) => getElementDisplayLabel(c, visible).toLowerCase() === needle);
    if (exact.length === 1) return { status: "resolved", elements: exact };
    const finalPool = exact.length > 1 ? exact : candidates;
    return {
      status: "ambiguous",
      queryLabel: query.name,
      candidates: finalPool.map((c) => ({
        id: c.id,
        label: getElementDisplayLabel(c, visible),
        type: c.type,
      })),
    };
  }

  if (query.kind === "by_spatial" && query.spatial) {
    const pool = query.elementType
      ? visible.filter((el) => matchesElementType(el, query.elementType!))
      : visible.filter((el) => !(el.type === "text" && "containerId" in el && el.containerId));
    if (pool.length === 0) return { status: "not_found", queryLabel: `${query.spatial} object` };
    const sorted = [...pool].sort((a, b) => {
      if (query.spatial === "left") return a.x - b.x;
      if (query.spatial === "right") return b.x + b.width - (a.x + a.width);
      if (query.spatial === "top") return a.y - b.y;
      return b.y + b.height - (a.y + a.height);
    });
    return { status: "resolved", elements: [sorted[0]] };
  }

  if (query.kind === "by_ordinal" && query.ordinal) {
    const pool = query.elementType
      ? visible.filter((el) => matchesElementType(el, query.elementType!))
      : visible;
    const idx = query.ordinal - 1;
    if (idx < 0 || idx >= pool.length) {
      return { status: "not_found", queryLabel: `#${query.ordinal} ${query.elementType ?? "object"}` };
    }
    return { status: "resolved", elements: [pool[idx]] };
  }

  if (query.kind === "by_group") {
    let gid = query.groupId;
    if (!gid) {
      const sel = visible.find((el) => selectedIds[el.id] && el.groupIds.length > 0);
      gid = sel?.groupIds[0];
    }
    if (!gid) return { status: "not_found", queryLabel: "group" };
    const members = visible.filter((el) => el.groupIds.includes(gid!));
    if (members.length === 0) return { status: "not_found", queryLabel: "group" };
    return { status: "resolved", elements: members };
  }

  return { status: "not_found", queryLabel: "target" };
}
