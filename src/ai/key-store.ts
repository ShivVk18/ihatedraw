"use client";

/**
 * Volatile in-memory BYOK store.
 * Security: API keys are NEVER persisted to localStorage, IndexedDB,
 * shared document state, or backend databases. Clearing or closing the tab
 * erases all keys.
 */
import { create } from "zustand";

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
    models: ["gemini-3-flash-preview", "gemini-3.1-flash-lite"],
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

export const ENABLED_AI_PROVIDERS: AIProviderId[] = ["gemini"];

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
