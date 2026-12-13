/**
 * The written page behind one canvas element: why it is there (`docNote`, also
 * shown in the outline) plus free-form blocks (`docBlocks`). Both live in the
 * element's `customData`, so autosave, realtime sync, undo and duplicating a
 * board carry them along. Everything here is pure.
 */
import type { CanvasElement } from "@sketchdoc/core/canvas-types";

export const DOC_BLOCK_TYPES = ["text", "heading", "bullet", "todo", "quote", "code", "divider"] as const;
export type DocBlockType = (typeof DOC_BLOCK_TYPES)[number];

export interface DocBlock {
  id: string;
  type: DocBlockType;
  text: string;
  /** To-do blocks only. */
  checked?: boolean;
}

export const newBlock = (type: DocBlockType = "text", text = ""): DocBlock => ({
  id: `b_${Math.random().toString(36).slice(2, 10)}`,
  type,
  text,
});

/* ---------------------------------------------------------- Stored data */

/** Stored blocks come from other clients and old boards: keep only what is valid. */
export function readBlocks(el: CanvasElement | undefined): DocBlock[] {
  const raw = el?.customData?.docBlocks;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((b: unknown): DocBlock[] => {
    if (typeof b !== "object" || b === null) return [];
    const { id, type, text, checked } = b as Record<string, unknown>;
    if (typeof id !== "string" || !(DOC_BLOCK_TYPES as readonly unknown[]).includes(type)) return [];
    return [{ id, type: type as DocBlockType, text: typeof text === "string" ? text : "", ...(checked === true ? { checked } : {}) }];
  });
}

export const readWhy = (el: CanvasElement | undefined): string =>
  typeof el?.customData?.docNote === "string" ? el.customData.docNote : "";

export const hasContent = (blocks: readonly DocBlock[]): boolean => blocks.some((b) => b.type === "divider" || Boolean(b.text.trim()));

export interface ElementDocPatch {
  why?: string;
  blocks?: readonly DocBlock[];
}

/** Writes a patch into the element's customData; empty values are removed. */
export function withDoc(el: CanvasElement, patch: ElementDocPatch): CanvasElement {
  const customData = { ...(el.customData ?? {}) };
  if (patch.why !== undefined) {
    // Stored as typed: trimming here would eat the space before the next word.
    if (patch.why.trim()) customData.docNote = patch.why;
    else delete customData.docNote;
  }
  if (patch.blocks !== undefined) {
    // An empty heading or to-do is kept: the user picked it and is about to write.
    const blank = patch.blocks.every((b) => b.type === "text" && !b.text.trim()) && patch.blocks.length <= 1;
    if (!blank) customData.docBlocks = patch.blocks;
    else delete customData.docBlocks;
  }
  return { ...el, customData, version: el.version + 1, updated: Date.now() };
}

/* ------------------------------------------------------------- Editing */

export interface EditResult {
  blocks: DocBlock[];
  /** Block and caret position to focus afterwards. */
  focus: { id: string; caret: number };
}

const at = (blocks: readonly DocBlock[], id: string) => blocks.findIndex((b) => b.id === id);

/** Enter: splits at the caret. Lists continue; Enter on an empty list item ends the list. */
export function splitBlock(blocks: readonly DocBlock[], id: string, start: number, end = start): EditResult {
  const i = at(blocks, id);
  const block = blocks[i]!;
  const list = block.type === "bullet" || block.type === "todo";
  if (list && !block.text) return setType(blocks, id, "text");
  const next = newBlock(list ? block.type : "text", block.text.slice(end));
  return {
    blocks: [...blocks.slice(0, i), { ...block, text: block.text.slice(0, start) }, next, ...blocks.slice(i + 1)],
    focus: { id: next.id, caret: 0 },
  };
}

/** Backspace at the start: first drops the formatting, then joins the block above. */
export function mergeBack(blocks: readonly DocBlock[], id: string): EditResult | null {
  const i = at(blocks, id);
  const block = blocks[i]!;
  if (block.type !== "text") return setType(blocks, id, "text");
  const prev = blocks[i - 1];
  if (!prev) return null;
  if (prev.type === "divider") return { blocks: blocks.filter((b) => b !== prev), focus: { id, caret: 0 } };
  return {
    blocks: blocks.filter((b) => b !== block).map((b) => (b === prev ? { ...b, text: b.text + block.text } : b)),
    focus: { id: prev.id, caret: prev.text.length },
  };
}

export function setType(blocks: readonly DocBlock[], id: string, type: DocBlockType, text?: string): EditResult {
  const i = at(blocks, id);
  const block = blocks[i]!;
  const value = text ?? block.text;
  if (type === "divider") {
    const after = newBlock("text", value);
    return { blocks: [...blocks.slice(0, i), { id, type, text: "" }, after, ...blocks.slice(i + 1)], focus: { id: after.id, caret: 0 } };
  }
  return { blocks: blocks.map((b) => (b.id === id ? { id, type, text: value } : b)), focus: { id, caret: value.length } };
}

export function moveBlock(blocks: readonly DocBlock[], id: string, by: -1 | 1): DocBlock[] {
  const i = at(blocks, id);
  const j = i + by;
  const out = [...blocks];
  if (j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** Puts a block at `to`, counted among the other blocks. Returns the same list if nothing moves. */
export function moveBlockTo(blocks: readonly DocBlock[], id: string, to: number): readonly DocBlock[] {
  const from = blocks.findIndex((b) => b.id === id);
  if (from < 0 || from === to) return blocks;
  const others = blocks.filter((b) => b.id !== id);
  return [...others.slice(0, to), blocks[from]!, ...others.slice(to)];
}

const SHORTCUTS: readonly [RegExp, DocBlockType][] = [
  [/^#{1,3} /, "heading"],
  [/^[-*] \[ ?\] /, "todo"],
  [/^\[ ?\] /, "todo"],
  [/^[-*] /, "bullet"],
  [/^> /, "quote"],
  [/^```/, "code"],
  [/^---$/, "divider"],
];

/** Markdown typed at the start of a plain block ("# ", "- ", "[] ", "> ", "```", "---"). */
export function matchShortcut(text: string): { type: DocBlockType; rest: string } | null {
  for (const [re, type] of SHORTCUTS) {
    const m = re.exec(text);
    if (m) return { type, rest: text.slice(m[0].length) };
  }
  return null;
}

/* ------------------------------------------------------------ Markdown */

export function markdownToBlocks(md: string): DocBlock[] {
  const out: DocBlock[] = [];
  let code: string[] | null = null;
  for (const line of md.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*```/.test(line)) {
      if (code) out.push(newBlock("code", code.join("\n")));
      code = code ? null : [];
    } else if (code) code.push(line);
    else if (line.trim()) {
      const text = line.trim();
      const done = /^(?:[-*] )?\[x\] (.*)$/i.exec(text);
      if (done) out.push({ ...newBlock("todo", done[1]), checked: true });
      else {
        const m = matchShortcut(text);
        out.push(m ? newBlock(m.type, m.rest.trim()) : newBlock("text", text));
      }
    }
  }
  if (code?.length) out.push(newBlock("code", code.join("\n")));
  return out;
}

export function blocksToMarkdown(blocks: readonly DocBlock[]): string {
  const line = (b: DocBlock): string => {
    switch (b.type) {
      case "heading":
        return `#### ${b.text}`;
      case "bullet":
        return `- ${b.text}`;
      case "todo":
        return `- [${b.checked ? "x" : " "}] ${b.text}`;
      case "quote":
        return b.text.split("\n").map((l) => `> ${l}`).join("\n");
      case "code":
        return `\`\`\`\n${b.text}\n\`\`\``;
      case "divider":
        return "---";
      default:
        return b.text;
    }
  };
  const list = (b?: DocBlock) => b?.type === "bullet" || b?.type === "todo";
  return blocks
    .filter((b) => b.type === "divider" || b.text.trim())
    .map((b, i, all) => `${i === 0 ? "" : list(b) && list(all[i - 1]) ? "\n" : "\n\n"}${line(b)}`)
    .join("");
}

/* ------------------------------------------------- What the board knows */

export interface DocLink {
  id: string;
  title: string;
  /** The arrow's own label, when it has one. */
  via?: string;
}

export interface ElementFacts {
  id: string;
  title: string;
  typeLabel: string;
  /** Detail text drawn on the card itself. */
  note: string;
  byAgent: boolean;
  from: DocLink[];
  to: DocLink[];
}

const SHAPE_NAMES: Partial<Record<CanvasElement["type"], string>> = {
  rectangle: "Box",
  squircle: "Box",
  pill: "Box",
  ellipse: "Circle",
  diamond: "Decision",
  triangle: "Triangle",
  hexagon: "Hexagon",
  star: "Star",
  sticky: "Note",
  frame: "Frame",
  line: "Line",
  arrow: "Arrow",
  freedraw: "Drawing",
  text: "Text",
  image: "Image",
};

const roleOf = (el: CanvasElement) => (typeof el.customData?.role === "string" ? el.customData.role : "");
const CHROME_ROLES = new Set(["group", "groupLabel", "skeleton", "decoration"]);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** The element that owns the page when `el` is selected, or null for drawing aids. */
export function docOwner(el: CanvasElement, elements: readonly CanvasElement[]): CanvasElement | null {
  const owner = el.type === "text" && el.containerId ? elements.find((e) => e.id === el.containerId && !e.isDeleted) : el;
  if (!owner || owner.isDeleted || !SHAPE_NAMES[owner.type] || CHROME_ROLES.has(roleOf(owner))) return null;
  return owner;
}

export function elementFacts(el: CanvasElement, elements: readonly CanvasElement[]): ElementFacts {
  const live = elements.filter((e) => !e.isDeleted);
  const byId = new Map(live.map((e) => [e.id, e]));
  const textsOf = new Map<string, CanvasElement[]>();
  for (const e of live) {
    if (e.type === "text" && e.containerId && e.text?.trim()) textsOf.set(e.containerId, [...(textsOf.get(e.containerId) ?? []), e]);
  }
  /** Label text, or "" for an unlabelled shape. Wrapped agent labels are one title. */
  const labelOf = (e: CanvasElement): { title: string; rest: string } => {
    const texts = textsOf.get(e.id) ?? [];
    const label = texts.find((t) => roleOf(t) === "label" || roleOf(t) === "edgeLabel");
    if (label) return { title: oneLine(label.text!), rest: "" };
    const raw = (e.type === "text" ? e.text : texts.find((t) => !roleOf(t))?.text) ?? "";
    const [first = "", ...more] = raw.split("\n").map((l) => l.trim()).filter(Boolean);
    return { title: first || (e.type === "frame" ? e.name?.trim() ?? "" : ""), rest: more.join(" ") };
  };
  const link = (id: string | undefined, via?: CanvasElement): DocLink[] => {
    const target = id ? byId.get(id) : undefined;
    if (!target) return [];
    const label = via ? labelOf(via).title : "";
    return [{ id: target.id, title: labelOf(target).title || `Untitled ${SHAPE_NAMES[target.type]?.toLowerCase() ?? "shape"}`, ...(label ? { via: label } : {}) }];
  };

  const linear = el.type === "arrow" || el.type === "line";
  let from: DocLink[] = [];
  let to: DocLink[] = [];
  if (linear) {
    from = link(el.startBinding?.elementId);
    to = link(el.endBinding?.elementId);
  } else {
    for (const e of live) {
      if (e.type !== "arrow" && e.type !== "line") continue;
      const a = e.startBinding?.elementId;
      const b = e.endBinding?.elementId;
      if (b === el.id && a !== el.id) from.push(...link(a, e));
      if (a === el.id && b !== el.id) to.push(...link(b, e));
    }
    const unique = (links: DocLink[]) => links.filter((l, i) => links.findIndex((o) => o.id === l.id) === i);
    from = unique(from);
    to = unique(to);
  }

  const shape = SHAPE_NAMES[el.type] ?? "Shape";
  const nodeRole = typeof el.customData?.nodeRole === "string" ? el.customData.nodeRole : "";
  const { title, rest } = labelOf(el);
  const cardNote = (textsOf.get(el.id) ?? []).find((t) => roleOf(t) === "note")?.text;
  return {
    id: el.id,
    title: title || (linear && from[0] && to[0] ? `${from[0].title} → ${to[0].title}` : `Untitled ${shape.toLowerCase()}`),
    typeLabel: nodeRole ? nodeRole[0]!.toUpperCase() + nodeRole.slice(1) : shape,
    note: oneLine(cardNote ?? rest),
    byAgent: el.customData?.createdBy === "agent",
    from,
    to,
  };
}

const listOf = (links: readonly DocLink[]) => {
  const names = links.slice(0, 3).map((l) => l.title);
  if (links.length > 3) names.push(`${links.length - 3} more`);
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
};

/**
 * What the drawing alone says about an element's purpose. Only restates what is
 * on the board (its note and its arrows); it never guesses a reason.
 */
export function whyFromBoard(f: ElementFacts): string {
  const parts: string[] = [];
  if (f.note) parts.push(/[.!?…]$/.test(f.note) ? f.note : `${f.note}.`);
  if (f.from.length && f.to.length) parts.push(`It links ${listOf(f.from)} to ${listOf(f.to)}.`);
  else if (f.from.length) parts.push(`It follows from ${listOf(f.from)}.`);
  else if (f.to.length) parts.push(`It leads to ${listOf(f.to)}.`);
  return parts.join(" ");
}
