import { getPreference, setPreference } from "@/local/persistence";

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
};

const PREF_KEY = "ai_construction_prefs";

export async function loadConstructionPrefs(): Promise<AIConstructionPreferences> {
  const saved = await getPreference<Partial<AIConstructionPreferences>>(PREF_KEY, {});
  return { ...DEFAULT_CONSTRUCTION_PREFS, ...saved };
}

export async function saveConstructionPrefs(
  prefs: AIConstructionPreferences,
): Promise<void> {
  await setPreference(PREF_KEY, prefs);
}

export function isReducedMotionActive(prefs: AIConstructionPreferences): boolean {
  if (!prefs.respectReducedMotion) return false;
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
