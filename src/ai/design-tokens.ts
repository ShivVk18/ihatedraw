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
