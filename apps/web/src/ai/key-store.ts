"use client";

/**
 * Volatile in-memory BYOK store.
 * Security: API keys are NEVER persisted to localStorage, IndexedDB,
 * shared document state, or backend databases. Clearing or closing the tab
 * erases all keys.
 */
import { create } from "zustand";

import { AI_PROVIDERS, type AIProviderId } from "@sketchdoc/ai/config";

export {
  AI_PROVIDERS,
  ENABLED_AI_PROVIDERS,
  GEMINI_DETAILED_MODEL,
  isHigherLatencyModel,
  resolveModelForQuality,
  type AIProviderId,
  type GenerationQualityMode,
  type ProviderPreset,
} from "@sketchdoc/ai/config";

interface BYOKState {
  activeProvider: AIProviderId;
  keys: Record<AIProviderId, string>;
  models: Record<AIProviderId, string>;
  customBaseUrl: string;
  setActiveProvider: (provider: AIProviderId) => void;
  setKey: (provider: AIProviderId, key: string) => void;
  setModel: (provider: AIProviderId, model: string) => void;
  setCustomBaseUrl: (url: string) => void;
  clearAllKeys: () => void;
}

export const useBYOKStore = create<BYOKState>((set) => ({
  activeProvider: "gemini",
  keys: { openai: "", gemini: "", anthropic: "", custom: "" },
  models: {
    openai: AI_PROVIDERS.openai.defaultModel,
    gemini: AI_PROVIDERS.gemini.defaultModel,
    anthropic: AI_PROVIDERS.anthropic.defaultModel,
    custom: AI_PROVIDERS.custom.defaultModel,
  },
  customBaseUrl: "https://api.openai.com/v1",
  setActiveProvider: (activeProvider) => set({ activeProvider }),
  setKey: (provider, key) =>
    set((s) => ({
      keys: {
        ...s.keys,
        [provider]: key.trim().replace(/^["']|["']$/g, "").trim(),
      },
    })),
  setModel: (provider, model) =>
    set((s) => ({ models: { ...s.models, [provider]: model.trim() } })),
  setCustomBaseUrl: (customBaseUrl) => set({ customBaseUrl: customBaseUrl.trim() }),
  clearAllKeys: () =>
    set({ keys: { openai: "", gemini: "", anthropic: "", custom: "" } }),
}));
