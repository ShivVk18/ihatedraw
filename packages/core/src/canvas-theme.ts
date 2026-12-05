/**
 * Literal colours and type sizes for canvas elements (ADR-012). Canvas
 * elements store hex values, not CSS variables, so the theme is a plain
 * object. The type lives here; Agent B's `@sketchdoc/ui/tokens` exports values
 * that satisfy it, and `toCanvasElements(graph, theme)` takes one.
 */

/**
 * Card tones. Every diagram role maps to one tone; the role tag is always
 * printed on the card too, so colour is never the only signal.
 */
export const CANVAS_TONES = ["ink", "neutral", "accent", "warm", "positive", "caution", "muted", "sticky"] as const;
export type CanvasTone = (typeof CANVAS_TONES)[number];

export interface ToneColors {
  fill: string;
  stroke: string;
  /** Colour of the small mono role tag on the card. */
  tag: string;
  strokeStyle: "solid" | "dashed";
}

export interface CanvasTheme {
  /** Canvas background. */
  canvas: string;
  text: string;
  textMuted: string;
  /** Group containers (§7: #F4F5F7, radius 16). */
  group: { fill: string; stroke: string; label: string };
  connector: string;
  accent: string;
  accentSoft: string;
  /** Faint placeholder boxes shown while a diagram is drawing. */
  skeleton: string;
  /** Chip behind edge labels and pins. */
  chip: { fill: string; stroke: string };
  tone: Record<CanvasTone, ToneColors>;
  font: {
    /** Canvas font family ids: 2 = UI sans (Inter Tight), 3 = mono (JetBrains Mono). */
    sans: 2;
    mono: 3;
    labelSize: number;
    noteSize: number;
    roleSize: number;
    groupSize: number;
    edgeLabelSize: number;
    titleSize: number;
  };
  radius: { card: number; group: number };
  strokeWidth: number;
}

/** Built-in light theme. Mirrors the §4 tokens; B's token-sync test checks it. */
export const DEFAULT_CANVAS_THEME: CanvasTheme = {
  canvas: "#F8F8FA",
  text: "#16181D",
  textMuted: "#5B5F69",
  group: { fill: "#F4F5F7", stroke: "#E1E2E7", label: "#3A3D45" },
  connector: "#9AA3BD",
  accent: "#2F5BFF",
  accentSoft: "#EEF1FF",
  skeleton: "#E1E2E7",
  chip: { fill: "#FFFFFF", stroke: "#E1E2E7" },
  tone: {
    ink: { fill: "#FFFFFF", stroke: "#16181D", tag: "#5B5F69", strokeStyle: "solid" },
    neutral: { fill: "#FFFFFF", stroke: "#DADCE2", tag: "#5B5F69", strokeStyle: "solid" },
    accent: { fill: "#EEF1FF", stroke: "#2F5BFF", tag: "#1E3FD0", strokeStyle: "solid" },
    warm: { fill: "#FFF6EC", stroke: "#F6DDBF", tag: "#9A5B12", strokeStyle: "solid" },
    positive: { fill: "#E3F7EA", stroke: "#17663A", tag: "#17663A", strokeStyle: "solid" },
    caution: { fill: "#FFF1DE", stroke: "#9A5B12", tag: "#9A5B12", strokeStyle: "solid" },
    muted: { fill: "#F1F2F5", stroke: "#6B6F79", tag: "#5B5F69", strokeStyle: "dashed" },
    sticky: { fill: "#FFFBD9", stroke: "#E1D9A6", tag: "#5B5F69", strokeStyle: "solid" },
  },
  font: { sans: 2, mono: 3, labelSize: 18, noteSize: 13, roleSize: 11, groupSize: 13, edgeLabelSize: 13, titleSize: 22 },
  radius: { card: 16, group: 16 },
  strokeWidth: 1.5,
};
