import type { DiagramKind } from "@sketchdoc/core/diagram";

/** What the AI bar's output picker makes. All run through the diagram engine (and Pip). */
export type OutputKind = "diagram" | "mindmap" | "timeline" | "notes" | "flashcards" | "auto";

export interface OutputSpec {
  label: string;
  /** Forced diagram kind; undefined lets the model choose. */
  kind?: DiagramKind;
  /** Extra shaping sent as <format> in the request. */
  hint?: string;
}

export const OUTPUTS: Record<OutputKind, OutputSpec> = {
  diagram: { label: "Diagram" },
  mindmap: { label: "Mind map", kind: "mindMap" },
  timeline: { label: "Timeline", kind: "timeline" },
  notes: {
    label: "Notes",
    kind: "hierarchy",
    hint: "Structured notes: the main topics as parents, with short point-form cards under each. One idea per card.",
  },
  flashcards: {
    label: "Flashcards",
    kind: "matrix",
    hint: "Flashcards: one card per term or question. Card title is the term or question; the card's note is the answer, under 20 words. No arrows between cards.",
  },
  auto: {
    label: "Auto",
    hint: "Choose the most useful format for this request: a diagram, mind map, timeline, notes or flashcards.",
  },
};

export const OUTPUT_ORDER: OutputKind[] = ["diagram", "mindmap", "timeline", "notes", "flashcards", "auto"];
