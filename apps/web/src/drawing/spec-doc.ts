/**
 * Spec view of a canvas: a read-only outline derived from the scene so the
 * board and its written spec stay linked. Nothing here is persisted; every
 * section is computed from the current elements on each render.
 */
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { blocksToMarkdown, hasContent, readBlocks, type DocBlock } from "./element-doc";

export type SpecKind = "component" | "decision" | "note";

export interface SpecSection {
  /** Canvas element id this section is linked to. */
  id: string;
  number: string;
  kind: SpecKind;
  /** Short lowercase type label, e.g. "service", "store", "client". */
  typeLabel: string;
  title: string;
  body: string;
  /** The element page's blocks; empty when nothing is written there. */
  blocks: DocBlock[];
  outgoing: string[];
  incoming: string[];
}

export interface SpecGroup {
  number: string;
  title: string;
  sections: SpecSection[];
}

const CONTAINER_TYPES = new Set([
  "rectangle",
  "squircle",
  "pill",
  "ellipse",
  "diamond",
  "triangle",
  "hexagon",
  "star",
  "sticky",
]);

const roleOf = (el: CanvasElement) => (typeof el.customData?.role === "string" ? el.customData.role : "");

const isAiGroupChrome = (el: CanvasElement) =>
  ["group", "groupLabel", "skeleton"].includes(roleOf(el)) || el.id.includes("_grp_") || el.id.includes("_grplbl_");

/** Node type recorded by the diagram renderer, mapped to the spec's labels. */
function diagramTypeLabel(el: CanvasElement): string | null {
  const t = el.customData?.nodeType;
  if (typeof t !== "string") return null;
  if (t === "database" || t === "cache" || t === "queue") return "store";
  if (t === "client" || t === "external") return "client";
  return "service";
}

function inferTypeLabel(el: CanvasElement, text: string, technical: boolean): string {
  const fromDiagram = diagramTypeLabel(el);
  if (fromDiagram) return fromDiagram;
  if (el.type === "sticky") return "note";
  if (el.type === "diamond") return "decision";
  if (el.type === "text") return "text";
  if (!technical) return "box";
  const t = text.toLowerCase();
  if (/\b(db|database|postgres|mysql|redis|cache|store|storage|bucket|s3|queue|kafka|table|ledger)\b/.test(t)) return "store";
  if (/\b(client|web|app|ui|browser|mobile|ios|android|frontend|user|customer|dashboard)\b/.test(t)) return "client";
  if (/\b(api|service|server|worker|gateway|auth|backend|lambda|function|job|processor|webhook)\b/.test(t)) return "service";
  if (el.type === "ellipse") return "node";
  return "component";
}

function splitLabel(text: string): { title: string; body: string } {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return { title: lines[0] ?? "", body: lines.slice(1).join(" ") };
}

/** Rows of ~80 canvas units, then left to right. */
function readingOrder(a: CanvasElement, b: CanvasElement) {
  const ra = Math.round(a.y / 80);
  const rb = Math.round(b.y / 80);
  return ra !== rb ? ra - rb : a.x - b.x;
}

export function deriveSpec(elements: readonly CanvasElement[], technical = false): SpecGroup[] {
  // Diagram decorations (pins, axes, titles, caveat chips) are drawing aids, not content.
  const live = elements.filter((el) => !el.isDeleted && roleOf(el) !== "decoration");
  const byId = new Map(live.map((el) => [el.id, el]));

  // Container id → its bound label text. Diagram cards hold a type tag,
  // a label and a note: the label is the title, the note becomes body text.
  const labelOf = new Map<string, string>();
  const noteOf = new Map<string, string>();
  for (const el of live) {
    if (el.type !== "text" || !el.containerId || !el.text) continue;
    const role = roleOf(el);
    if (role === "type") continue;
    if (role === "note") noteOf.set(el.containerId, el.text);
    else if (role === "label" || !labelOf.has(el.containerId) || !role) labelOf.set(el.containerId, el.text);
  }

  const candidates: { el: CanvasElement; text: string }[] = [];
  for (const el of live) {
    if (isAiGroupChrome(el)) continue;
    if (CONTAINER_TYPES.has(el.type)) {
      const label = labelOf.get(el.id)?.trim();
      const docNote = typeof el.customData?.docNote === "string" ? el.customData.docNote.trim() : "";
      const note = docNote || noteOf.get(el.id)?.trim() || "";
      if (label || note) {
        const titleText = label || "Untitled box";
        const text = note ? `${titleText}\n${note}` : titleText;
        candidates.push({ el, text });
      }
    } else if (el.type === "text" && !el.containerId && el.text?.trim()) {
      candidates.push({ el, text: el.text.trim() });
    }
  }
  candidates.sort((a, b) => readingOrder(a.el, b.el));

  const titleOf = new Map(candidates.map((c) => [c.el.id, splitLabel(c.text).title]));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const el of live) {
    if (el.type !== "arrow" && el.type !== "line") continue;
    const from = el.startBinding?.elementId;
    const to = el.endBinding?.elementId;
    if (!from || !to || !byId.has(from) || !byId.has(to)) continue;
    const toTitle = titleOf.get(to);
    const fromTitle = titleOf.get(from);
    if (toTitle) outgoing.set(from, [...(outgoing.get(from) ?? []), toTitle]);
    if (fromTitle) incoming.set(to, [...(incoming.get(to) ?? []), fromTitle]);
  }

  const buckets: Record<SpecKind, { el: CanvasElement; text: string }[]> = { component: [], decision: [], note: [] };
  for (const c of candidates) {
    const kind: SpecKind = c.el.type === "diamond" ? "decision" : c.el.type === "sticky" || c.el.type === "text" ? "note" : "component";
    buckets[kind].push(c);
  }

  const groups: SpecGroup[] = [];
  const titles: Record<SpecKind, string> = { component: technical ? "Components" : "Main points", decision: "Decisions", note: "Notes" };
  for (const kind of ["component", "decision", "note"] as const) {
    const items = buckets[kind];
    if (items.length === 0) continue;
    const g = groups.length + 1;
    groups.push({
      number: String(g),
      title: titles[kind],
      sections: items.map(({ el, text }, i) => {
        const firstNl = text.indexOf("\n");
        const title = firstNl === -1 ? text : text.slice(0, firstNl).trim();
        const body = firstNl === -1 ? "" : text.slice(firstNl + 1).trim();
        const blocks = readBlocks(el);
        return {
          id: el.id,
          number: `${g}.${i + 1}`,
          kind,
          typeLabel: inferTypeLabel(el, text, technical),
          title,
          body,
          blocks: hasContent(blocks) ? blocks : [],
          outgoing: [...new Set(outgoing.get(el.id) ?? [])],
          incoming: [...new Set(incoming.get(el.id) ?? [])],
        };
      }),
    });
  }
  return groups;
}

/** Maps any element (including a bound label) to the section it belongs to. */
export function sectionIdFor(elementId: string, elements: readonly CanvasElement[], sectionIds: ReadonlySet<string>): string | null {
  if (sectionIds.has(elementId)) return elementId;
  const el = elements.find((e) => e.id === elementId);
  if (el?.containerId && sectionIds.has(el.containerId)) return el.containerId;
  return null;
}

export function specToMarkdown(title: string, groups: readonly SpecGroup[]): string {
  const out: string[] = [`# ${title}`, ""];
  for (const g of groups) {
    out.push(`## ${g.number}. ${g.title}`, "");
    for (const s of g.sections) {
      out.push(`### ${s.number} ${s.title} \`${s.typeLabel}\``);
      if (s.body) out.push("", s.body);
      if (s.outgoing.length) out.push("", `- Calls: ${s.outgoing.join(", ")}`);
      if (s.incoming.length) out.push(`${s.outgoing.length ? "" : "\n"}- Called by: ${s.incoming.join(", ")}`);
      if (s.blocks.length) out.push("", blocksToMarkdown(s.blocks));
      out.push("");
    }
  }
  return out.join("\n").trim() + "\n";
}

export function specToTickets(groups: readonly SpecGroup[], technical = false): string {
  const lines: string[] = [];
  for (const g of groups) {
    if (g.title === "Notes") continue;
    for (const s of g.sections) {
      const detail = s.body || (s.kind === "decision" ? "Decide and document the outcome" : (technical ? `Implement the ${s.typeLabel}` : "To do"));
      lines.push(`- [ ] §${s.number} ${s.title} — ${detail}`);
    }
  }
  return lines.join("\n") + "\n";
}
