/**
 * Provider presets, model routing and construction-preference defaults.
 * Pure data and functions: safe to import from the browser, the server and workers.
 * The browser-only state lives in apps/web (key-store.ts, construction-prefs.ts).
 */

export type AIProviderId = "openai" | "gemini" | "anthropic" | "custom";
export type GenerationQualityMode = "fast" | "detailed";

export function isHigherLatencyModel(model: string): boolean {
  const m = model.toLowerCase();
  return m.includes("opus") || m.startsWith("o4") || m.startsWith("o3");
}

export interface ProviderPreset {
  id: AIProviderId;
  label: string;
  defaultModel: string;
  models: string[];
  placeholder: string;
}

export const AI_PROVIDERS: Record<AIProviderId, ProviderPreset> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    defaultModel: "gpt-5.2",
    models: ["gpt-5.2", "gpt-4.1", "gpt-4.1-mini", "o4-mini"],
    placeholder: "sk-...",
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    defaultModel: "gemini-3-flash-preview",
    models: ["gemini-3-flash-preview", "gemini-3.1-flash-lite", "gemini-3-pro-preview"],
    placeholder: "AIza...",
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    defaultModel: "claude-sonnet-4-5-20250929",
    models: [
      "claude-sonnet-4-5-20250929",
      "claude-opus-4-1-20250805",
      "claude-haiku-4-5-20251001",
    ],
    placeholder: "sk-ant-...",
  },
  custom: {
    id: "custom",
    label: "Custom (OpenAI-compatible)",
    defaultModel: "gpt-4.1",
    models: [],
    placeholder: "Bearer key (optional for local)",
  },
};

/** Pro model used for Gemini "Detailed" generations. */
export const GEMINI_DETAILED_MODEL = "gemini-3-pro-preview";

/**
 * Gemini: Fast runs a Flash model (the picked one, or the default Flash when
 * a Pro model is picked); Detailed runs Pro (the picked one, or the default
 * Pro). Other providers always use the picked model.
 */
export function resolveModelForQuality(provider: AIProviderId, selected: string, quality: GenerationQualityMode): string {
  if (provider !== "gemini") return selected;
  const isPro = /pro/i.test(selected);
  if (quality === "detailed") return isPro ? selected : GEMINI_DETAILED_MODEL;
  return isPro ? AI_PROVIDERS.gemini.defaultModel : selected;
}

export const ENABLED_AI_PROVIDERS: AIProviderId[] = ["gemini"];

export type ConstructionSpeed = "slow" | "normal" | "fast";
export type ConstructionStyle = "cursor" | "progressive" | "instant";

export interface AIConstructionPreferences {
  speed: ConstructionSpeed;
  style: ConstructionStyle;
  cursorVisible: boolean;
  pauseBetweenSections: boolean;
  connectorAnimation: boolean;
  textReveal: boolean;
  autoLayout: boolean;
  respectReducedMotion: boolean;
  /** Show Pip, the drawing mascot, while a diagram is generated. */
  showPip: boolean;
}

export const DEFAULT_CONSTRUCTION_PREFS: AIConstructionPreferences = {
  speed: "normal",
  style: "cursor",
  cursorVisible: true,
  pauseBetweenSections: true,
  connectorAnimation: true,
  textReveal: true,
  autoLayout: true,
  respectReducedMotion: true,
  showPip: true,
};

export function isReducedMotionActive(prefs: AIConstructionPreferences): boolean {
  if (!prefs.respectReducedMotion) return false;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
