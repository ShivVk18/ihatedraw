import type { AINode } from "./schema";

export const SKETCH_PALETTE = {
  canvas: "#FAF9F6",
  primaryText: "#252824",
  nodeBg: "#FFFFFF",
  nodeBorder: "#B8B5AD",
  connector: "#68665F",
  secondaryLabel: "#77746D",
  decisionBg: "#FFF1D6",
  successBg: "#E5F1EC",
  errorBg: "#FCE9E5",
  aiAccent: "#C94F36",
  groupBg: "#F4F2EC",
  groupBorder: "#C5C2B8",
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
