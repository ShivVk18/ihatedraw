/**
 * Design-token values as TypeScript constants (contract B.1). Dependency-free
 * (no React), so packages/ai may import it. Mirrors `styles/tokens.css`; the
 * token-sync test fails if they drift. Canvas elements store literal colours,
 * which is why canvas code reads these values rather than CSS variables.
 */

export const lightTokens = {
  "--bg-app": "#ecedf0",
  "--bg-panel": "#ffffff",
  "--bg-subtle": "#f7f7f9",
  "--bg-muted": "#f1f2f5",
  "--hover": "#f1f2f5",
  "--canvas-bg": "#f8f8fa",
  "--canvas-dot": "#d3d5dc",
  "--border": "#e1e2e7",
  "--border-strong": "#dadce2",
  "--ink": "#16181d",
  "--ink-2": "#3a3d45",
  "--ink-3": "#5b5f69",
  "--ink-4": "#61656f",
  "--on-ink-3": "#9a9ea8",
  "--accent": "#2f5bff",
  "--accent-soft": "#eef1ff",
  "--accent-hover": "#1e3fd0",
  "--agent": "#c8f45a",
  "--agent-ink": "#16181d",
  "--mention-bg": "#2a2d35",
  "--mention-ink": "#c9d4ff",
  "--status-synced-bg": "#e3f7ea",
  "--status-synced-ink": "#17663a",
  "--status-changed-bg": "#fff1de",
  "--status-changed-ink": "#9a5b12",
  "--status-none-bg": "#f1f2f5",
  "--status-none-ink": "#5b5f69",
  "--danger": "#c5283d",
  "--sticky": "#fffbd9",
  "--decision": "#fff6ec",
  "--decision-line": "#f6ddbf",
  "--cache": "#fff6ec",
  "--database": "#eef1ff",
  "--connector": "#b4bdd8",
  "--folder-stone": "#6b6f79",
  "--folder-clay": "#c2553a",
  "--folder-amber": "#b7801b",
  "--folder-olive": "#7a8a2e",
  "--folder-moss": "#2f8a55",
  "--folder-teal": "#1f8a86",
  "--folder-slate": "#2f5bff",
  "--folder-plum": "#8a4fb0",
  "--sidebar-hover": "#e2e4e9",
} as const;

export type TokenName = keyof typeof lightTokens;

export const darkTokens: Record<TokenName, string> = {
  ...lightTokens,
  "--bg-app": "#0e0f12",
  "--bg-panel": "#17191e",
  "--bg-subtle": "#1b1d23",
  "--bg-muted": "#22252c",
  "--hover": "#22252c",
  "--canvas-bg": "#121418",
  "--canvas-dot": "#2c2f37",
  "--border": "#2a2d35",
  "--border-strong": "#343842",
  "--ink": "#eef0f4",
  "--ink-2": "#c9ccd4",
  "--ink-3": "#a3a7b1",
  "--ink-4": "#8d919c",
  "--accent": "#6f8dff",
  "--accent-soft": "#1d2440",
  "--accent-hover": "#93a9ff",
  "--agent-ink": "#0e0f12",
  "--status-synced-bg": "#14301f",
  "--status-synced-ink": "#7fd8a2",
  "--status-changed-bg": "#3a2a12",
  "--status-changed-ink": "#f2bd73",
  "--status-none-bg": "#22252c",
  "--status-none-ink": "#a3a7b1",
  "--danger": "#ff6b7d",
  "--sticky": "#3a3720",
  "--decision": "#33281c",
  "--decision-line": "#5a4127",
  "--cache": "#33281c",
  "--database": "#1d2440",
  "--connector": "#4b5470",
  "--folder-stone": "#8d919c",
  "--folder-clay": "#e58a6f",
  "--folder-amber": "#e1ad55",
  "--folder-olive": "#b4c35a",
  "--folder-moss": "#6fd09a",
  "--folder-teal": "#5fc4bf",
  "--folder-slate": "#8aa2ff",
  "--folder-plum": "#c18ae0",
  "--sidebar-hover": "#1d2026",
};

export const tokens = { light: lightTokens as Record<TokenName, string>, dark: darkTokens } as const;

/** Browser chrome colour (`<meta name="theme-color">`). */
export const themeColor = { light: lightTokens["--bg-app"], dark: darkTokens["--bg-app"] } as const;

/* ------------------------------------------------------------------ Canvas */

/**
 * TODO(agent/ai merge): delete this mirror, `import type { CanvasTheme } from
 * "@outpost/core/canvas-theme"` (ADR-012) and declare `canvasTheme` with
 * `satisfies { light: CanvasTheme; dark: CanvasTheme }`. Mirrors
 * agent/ai:packages/core/src/canvas-theme.ts exactly.
 */
export const CANVAS_TONES = ["ink", "neutral", "accent", "warm", "positive", "caution", "muted", "sticky"] as const;
export type CanvasTone = (typeof CANVAS_TONES)[number];
export interface ToneColors {
  fill: string;
  stroke: string;
  tag: string;
  strokeStyle: "solid" | "dashed";
}
export interface CanvasTheme {
  canvas: string;
  text: string;
  textMuted: string;
  group: { fill: string; stroke: string; label: string };
  connector: string;
  accent: string;
  accentSoft: string;
  skeleton: string;
  chip: { fill: string; stroke: string };
  tone: Record<CanvasTone, ToneColors>;
  font: {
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

/** Canvas-only colours with no UI token (connector lines need more contrast than UI dividers). */
interface CanvasExtras {
  groupFill: string;
  connector: string;
  stickyStroke: string;
}

function canvasThemeFrom(t: Record<TokenName, string>, x: CanvasExtras): CanvasTheme {
  const c = (v: string) => v.toUpperCase();
  const tone = (fill: string, stroke: string, tag: string, strokeStyle: "solid" | "dashed" = "solid"): ToneColors => ({
    fill: c(fill),
    stroke: c(stroke),
    tag: c(tag),
    strokeStyle,
  });
  return {
    canvas: c(t["--canvas-bg"]),
    text: c(t["--ink"]),
    textMuted: c(t["--ink-3"]),
    group: { fill: c(x.groupFill), stroke: c(t["--border"]), label: c(t["--ink-2"]) },
    connector: c(x.connector),
    accent: c(t["--accent"]),
    accentSoft: c(t["--accent-soft"]),
    skeleton: c(t["--border"]),
    chip: { fill: c(t["--bg-panel"]), stroke: c(t["--border"]) },
    tone: {
      ink: tone(t["--bg-panel"], t["--ink"], t["--ink-3"]),
      neutral: tone(t["--bg-panel"], t["--border-strong"], t["--ink-3"]),
      accent: tone(t["--accent-soft"], t["--accent"], t["--accent-hover"]),
      warm: tone(t["--decision"], t["--decision-line"], t["--status-changed-ink"]),
      positive: tone(t["--status-synced-bg"], t["--status-synced-ink"], t["--status-synced-ink"]),
      caution: tone(t["--status-changed-bg"], t["--status-changed-ink"], t["--status-changed-ink"]),
      muted: tone(t["--bg-muted"], t["--folder-stone"], t["--ink-3"], "dashed"),
      sticky: tone(t["--sticky"], x.stickyStroke, t["--ink-3"]),
    },
    font: { sans: 2, mono: 3, labelSize: 18, noteSize: 13, roleSize: 11, groupSize: 13, edgeLabelSize: 13, titleSize: 22 },
    radius: { card: 16, group: 16 },
    strokeWidth: 1.5,
  };
}

export const canvasTheme: { light: CanvasTheme; dark: CanvasTheme } = {
  light: canvasThemeFrom(lightTokens, { groupFill: "#f4f5f7", connector: "#9aa3bd", stickyStroke: "#e1d9a6" }),
  dark: canvasThemeFrom(darkTokens, { groupFill: "#1b1d23", connector: "#5d6684", stickyStroke: "#5a5530" }),
};

/** Literal colours the native canvas writes into new elements. */
export const canvasColors = {
  ink: "#16181D",
  white: "#FFFFFF",
  cardStroke: "#DADCE2",
  stickyFill: "#FFFBD9",
  stickyStroke: "#EFE3A0",
  frameStroke: "#6B6F79",
  glassStroke: "#60A5FA",
  glassFill: "#3B82F6",
  glassShadow: "#0F172A",
  exportBackground: "#FFFFFF",
  /** Strokes treated as "default ink" when picking a readable text colour (old and new palettes). */
  defaultInks: ["#16181d", "#262421", "#2b2a28"],
  /** Card strokes that should get ink text rather than the stroke colour. */
  quietStrokes: ["#dadce2", "#e1e2e7"],
  mixedSwatch: "#6366F1",
} as const;

/** Inspector colour presets. */
export const canvasSwatches = {
  stroke: ["#16181D", "#5B5F69", "#2F5BFF", "#9A5B12", "#17663A", "#1F8A86", "#C5283D"],
  fill: ["transparent", "#FFFFFF", "#F7F7F9", "#EEF1FF", "#FFFBD9", "#E3F7EA", "#FFF6EC"],
} as const;

/** Fills for the starter shapes in the assets popover. */
export const starterFills = {
  plain: "#ffffff",
  decision: "#fff6ec",
  note: "#fffbd9",
  service: "#eef1ff",
  database: "#e3f7ea",
} as const;

/** Collaborator cursor colours (distinct, readable on the canvas). */
export const peerColors = ["#c4532d", "#2f8a86", "#5d7189", "#4f8a5b", "#94566f", "#c28a1e"] as const;
export const peerCursorOutline = "#ffffff";
