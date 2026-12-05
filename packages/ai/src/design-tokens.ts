import type { AINode } from "./schema";

export const SKETCH_PALETTE = {
  canvas: "#F8F8FA",
  primaryText: "#16181D",
  nodeBg: "#FFFFFF",
  nodeBorder: "#DADCE2",
  connector: "#B4BDD8",
  secondaryLabel: "#5B5F69",
  decisionBg: "#FFF6EC",
  successBg: "#E3F7EA",
  errorBg: "#FDECEE",
  aiAccent: "#2F5BFF",
  groupBg: "#F7F7F9",
  groupBorder: "#E1E2E7",
} as const;

/**
 * Selects restrained semantic fill and crisp border colors for a node.
 * Avoids rainbow coloring; uses semantic tints only for decisions, success, and error states.
 */
export function resolveNodeColors(
  node: Pick<AINode, "label" | "description" | "shape" | "strokeColor" | "backgroundColor">,
): { strokeColor: string; backgroundColor: string; textColor: string } {
  const strokeColor = node.strokeColor ?? SKETCH_PALETTE.nodeBorder;
  const textColor = SKETCH_PALETTE.primaryText;

  if (node.backgroundColor) {
    return { strokeColor, backgroundColor: node.backgroundColor, textColor };
  }

  const text = `${node.label} ${node.description ?? ""}`.toLowerCase();
  if (node.shape === "diamond") {
    return { strokeColor, backgroundColor: SKETCH_PALETTE.decisionBg, textColor };
  }
  if (/\b(error|fail|failure|invalid|denied|reject|alert|crash)\b/.test(text)) {
    return { strokeColor, backgroundColor: SKETCH_PALETTE.errorBg, textColor };
  }
  if (/\b(success|approved|valid|complete|dashboard|verified|ok)\b/.test(text)) {
    return { strokeColor, backgroundColor: SKETCH_PALETTE.successBg, textColor };
  }

  return { strokeColor, backgroundColor: SKETCH_PALETTE.nodeBg, textColor };
}

/* ---------------------------------------------------------------------------
 * Diagram spec v2 styling. Scene elements store literal colours, so the
 * design-system token values are mirrored here in one place.
 * ------------------------------------------------------------------------- */

export const DIAGRAM_THEME = {
  ink: "#16181D",
  inkSecondary: "#5B5F69",
  inkMuted: "#6B6F79",
  accent: "#2F5BFF",
  accentSoft: "#EEF1FF",
  white: "#FFFFFF",
  borderSoft: "#DADCE2",
  groupFill: "#F4F5F7",
  groupBorder: "#E1E2E7",
  cacheFill: "#FFF6EC",
  cacheBorder: "#F6DDBF",
  connector: "#9AA3BD",
  skeleton: "#E1E2E7",
  strokeWidth: 1.5,
  labelFontSize: 18,
  noteFontSize: 13,
  typeFontSize: 11.5,
  groupLabelFontSize: 13,
  edgeLabelFontSize: 13,
  /** canvas font family ids: 2 = UI sans (Inter Tight), 3 = mono (JetBrains Mono) */
  fontSans: 2,
  fontMono: 3,
} as const;

export interface DiagramNodeStyle {
  fill: string;
  stroke: string;
  strokeStyle: "solid" | "dashed";
  typeColor: string;
  /** Short mono tag shown above the label. */
  typeTag: string;
}

export function diagramNodeStyle(type: string): DiagramNodeStyle {
  const t = DIAGRAM_THEME;
  switch (type) {
    case "client":
      return { fill: t.white, stroke: t.borderSoft, strokeStyle: "solid", typeColor: t.inkMuted, typeTag: "client" };
    case "external":
      return { fill: t.white, stroke: t.borderSoft, strokeStyle: "solid", typeColor: t.inkMuted, typeTag: "external" };
    case "edge":
      return { fill: t.white, stroke: t.borderSoft, strokeStyle: "solid", typeColor: t.accent, typeTag: "edge" };
    case "gateway":
      return { fill: t.white, stroke: t.borderSoft, strokeStyle: "solid", typeColor: t.accent, typeTag: "gateway" };
    case "database":
      return { fill: t.accentSoft, stroke: t.accent, strokeStyle: "solid", typeColor: t.accent, typeTag: "db" };
    case "cache":
      return { fill: t.cacheFill, stroke: t.cacheBorder, strokeStyle: "solid", typeColor: t.inkMuted, typeTag: "cache" };
    case "queue":
      return { fill: t.white, stroke: t.ink, strokeStyle: "dashed", typeColor: t.inkMuted, typeTag: "queue" };
    case "worker":
      return { fill: t.white, stroke: t.ink, strokeStyle: "dashed", typeColor: t.inkMuted, typeTag: "worker" };
    case "service":
    default:
      return { fill: t.white, stroke: t.ink, strokeStyle: "solid", typeColor: t.inkMuted, typeTag: "service" };
  }
}
