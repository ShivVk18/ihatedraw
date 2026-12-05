"use client";

/**
 * Mode-aware product copy (contract B.2). Plain words by default; technical
 * words only in Tech mode or when the user switches "Use technical words" on
 * (ADR-018). Mode changes labels, never features.
 */
import * as React from "react";

/** TODO(agent/ai merge): import `BoardMode` from "@outpost/core/context" (ADR-013). */
export const BOARD_MODES = ["study", "teaching", "research", "team", "tech", "business", "design", "personal"] as const;
export type BoardMode = (typeof BOARD_MODES)[number];

export type LabelKey =
  | "product.name"
  | "doc.name"
  | "doc.kicker"
  | "doc.empty"
  | "card.one"
  | "card.many"
  | "connector.one"
  | "connector.many"
  | "agent.output"
  | "agent.name"
  | "tasks.export"
  | "dashboard.headline"
  | "dashboard.headlineNoName"
  | "dashboard.progressTitle"
  | "dashboard.agentEmpty"
  | "dashboard.agentChanged"
  | "dashboard.review"
  | "composer.placeholder.dashboard"
  | "composer.placeholder.board"
  | "composer.submit.dashboard"
  | "tool.box"
  | "tool.note"
  | "tool.arrow"
  | "tool.lineArrow"
  | "tool.pen"
  | "tool.text"
  | "tool.makeDiagram"
  | "view.canvas"
  | "view.split"
  | "view.doc"
  | "status.docNone"
  | "status.docSynced"
  | "card.withDoc";

export interface DocAction {
  kind: "checklist" | "summary";
  label: string;
  /** Toast after copying. */
  done: string;
}

export interface Labels {
  readonly mode: BoardMode;
  readonly technical: boolean;
  t(key: LabelKey, vars?: Record<string, string | number>): string;
  /** "1 box", "6 boxes" (or nodes/edges when technical). */
  count(noun: "card" | "connector", n: number): string;
  readonly docActions: readonly DocAction[];
}

type Dict = Record<LabelKey, string>;

/** Every label key (for tests and tooling). */
export const LABEL_KEYS = (): LabelKey[] => Object.keys(base) as LabelKey[];

const NOTES_MODES: ReadonlySet<BoardMode> = new Set(["study", "teaching", "research", "personal"]);

const base: Dict = {
  "product.name": "Outpost",
  "doc.name": "Doc",
  "doc.kicker": "Doc · linked to canvas",
  "doc.empty": "Add boxes, notes or decisions to the canvas. Each one becomes a numbered section here, linked both ways.",
  "card.one": "box",
  "card.many": "boxes",
  "connector.one": "arrow",
  "connector.many": "arrows",
  "agent.output": "Changes",
  "agent.name": "Outpost",
  "tasks.export": "Checklist",
  "dashboard.headline": "What are we working on, {name}?",
  "dashboard.headlineNoName": "What are we working on today?",
  "dashboard.progressTitle": "Recently finished",
  "dashboard.agentEmpty": "Paste your notes or describe what you need above, and Outpost will make your first board.",
  "dashboard.agentChanged": "“{title}” changed {when}. Open it to pick up where you left off.",
  "dashboard.review": "Open board",
  "composer.placeholder.dashboard": "Paste your notes or describe what you need",
  "composer.placeholder.board": "Ask Outpost to organise, explain or draw…",
  "composer.submit.dashboard": "Make a board",
  "tool.box": "Box",
  "tool.note": "Note",
  "tool.arrow": "Arrow",
  "tool.lineArrow": "Line arrow",
  "tool.pen": "Pen",
  "tool.text": "Text",
  "tool.makeDiagram": "Make a diagram",
  "view.canvas": "Canvas",
  "view.split": "Split",
  "view.doc": "Doc",
  "status.docNone": "no doc",
  "status.docSynced": "has doc",
  "card.withDoc": "Board + doc",
};

const notes: Partial<Dict> = {
  "doc.name": "Notes",
  "doc.kicker": "Notes · linked to canvas",
  "view.doc": "Notes",
  "status.docNone": "no notes",
  "status.docSynced": "has notes",
  "card.withDoc": "Board + notes",
};

const technical: Partial<Dict> = {
  "doc.name": "Spec",
  "doc.kicker": "Spec · linked to canvas",
  "doc.empty": "Add labelled nodes, decisions or notes to the canvas. Each one becomes a numbered spec section, linked both ways.",
  "card.one": "node",
  "card.many": "nodes",
  "connector.one": "edge",
  "connector.many": "edges",
  "agent.output": "Ops",
  "agent.name": "agent",
  "tasks.export": "Tickets",
  "composer.placeholder.board": "Tell the agent what to change…",
  "view.doc": "Spec",
  "status.docNone": "no spec",
  "status.docSynced": "has spec",
  "card.withDoc": "Board + spec",
  "tool.box": "Node",
  "tool.arrow": "Edge",
  "dashboard.review": "Review spec",
};

const byMode: Record<BoardMode, Partial<Dict>> = {
  study: {
    "dashboard.headline": "What are you learning today, {name}?",
    "dashboard.headlineNoName": "What are you learning today?",
    "dashboard.progressTitle": "Revision streak",
  },
  teaching: {
    "dashboard.headline": "What are we teaching today, {name}?",
    "dashboard.headlineNoName": "What are we teaching today?",
  },
  research: {
    "dashboard.headline": "What are you researching, {name}?",
    "dashboard.headlineNoName": "What are you researching?",
  },
  team: {
    "dashboard.headline": "What are we shipping, {name}?",
    "dashboard.headlineNoName": "What are we shipping?",
    "dashboard.progressTitle": "From board to shipped",
  },
  tech: {
    "dashboard.headline": "What are we shipping, {name}?",
    "dashboard.headlineNoName": "What are we shipping?",
    "dashboard.progressTitle": "From board to shipped",
  },
  business: {},
  design: {},
  personal: {},
};

function docActionsFor(mode: BoardMode, tech: boolean): DocAction[] {
  if (tech) {
    return [
      { kind: "checklist", label: "Create tickets", done: "Tickets copied as a checklist" },
      { kind: "summary", label: "Copy PR description", done: "PR description copied" },
    ];
  }
  if (mode === "team") {
    return [
      { kind: "checklist", label: "Send to tasks", done: "Tasks copied as a checklist" },
      { kind: "summary", label: "Copy summary", done: "Summary copied" },
    ];
  }
  if (mode === "research") {
    return [
      { kind: "summary", label: "Copy as Markdown", done: "Copied as Markdown" },
      { kind: "checklist", label: "Copy as checklist", done: "Checklist copied" },
    ];
  }
  return [
    { kind: "checklist", label: "Copy as checklist", done: "Checklist copied" },
    { kind: "summary", label: "Copy as text", done: "Copied as text" },
  ];
}

const plural = new Intl.PluralRules("en");

export function labelsFor(mode: BoardMode, opts?: { technical?: boolean; locale?: "en" }): Labels {
  const tech = mode === "tech" || Boolean(opts?.technical);
  const dict: Dict = {
    ...base,
    ...(NOTES_MODES.has(mode) ? notes : {}),
    ...byMode[mode],
    ...(tech ? technical : {}),
  };
  const t = (key: LabelKey, vars?: Record<string, string | number>) =>
    dict[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k] ?? ""));
  return {
    mode,
    technical: tech,
    t,
    count: (noun, n) => `${n} ${t(plural.select(n) === "one" ? `${noun}.one` : `${noun}.many`)}`,
    docActions: docActionsFor(mode, tech),
  };
}

const LabelsContext = React.createContext<Labels>(labelsFor("personal"));

export function LabelsProvider({
  mode,
  technical,
  children,
}: {
  mode: BoardMode;
  technical?: boolean;
  locale?: "en";
  children: React.ReactNode;
}) {
  const value = React.useMemo(() => labelsFor(mode, { technical }), [mode, technical]);
  return <LabelsContext.Provider value={value}>{children}</LabelsContext.Provider>;
}

/** Labels for the nearest provider (default: personal mode, plain words). */
export function useLabels(): Labels {
  return React.useContext(LabelsContext);
}
