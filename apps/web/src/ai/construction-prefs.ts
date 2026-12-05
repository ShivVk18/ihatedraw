import { getPreference, setPreference } from "@/local/persistence";
import { DEFAULT_CONSTRUCTION_PREFS, type AIConstructionPreferences } from "@sketchdoc/ai/config";

export {
  DEFAULT_CONSTRUCTION_PREFS,
  isReducedMotionActive,
  type AIConstructionPreferences,
  type ConstructionSpeed,
  type ConstructionStyle,
} from "@sketchdoc/ai/config";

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
