"use client";

/**
 * The board's AI composer: one store for the bottom AI bar, the generation
 * runner and Pip.
 *
 * Security: the Gemini key lives only in this in-memory store. It is never
 * written to localStorage, IndexedDB, cookies, shared document state or the
 * server; closing or reloading the tab erases it.
 */
import { create } from "zustand";
import { AI_PROVIDERS, type GenerationQualityMode } from "@sketchdoc/ai/config";
import type { AIGenerationMode } from "@sketchdoc/ai/schema";
import type { GenerationEmitter, SceneRect } from "@sketchdoc/ai/diagram";
import {
  DEFAULT_CONSTRUCTION_PREFS,
  loadConstructionPrefs,
  saveConstructionPrefs,
  type AIConstructionPreferences,
} from "@/ai/construction-prefs";
import { classifyGenerationError, describeGenerationError } from "./errors";
import type { OutputKind } from "./outputs";

/** A file attached to the prompt (sent inline to Gemini; never stored). */
export interface PromptAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  /** Base64 without the data: prefix. */
  data: string;
}

/** Inline request limit is 20 MB after base64; keep raw files well under it. */
export const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024;

/** Only Gemini is enabled for BYOK today. */
export const COMPOSER_PROVIDER = "gemini" as const;
export const GEMINI_MODELS = AI_PROVIDERS.gemini.models;

/**
 * Pip's state machine:
 * idle → waking → thinking → drawing ⇄ paused → done → returning → idle,
 * and any running state → error → returning → idle.
 */
export type PipPhase = "idle" | "waking" | "thinking" | "drawing" | "paused" | "done" | "error" | "returning";

export interface RunStats {
  firstCardMs: number | null;
  totalMs: number;
}

export interface LastRun {
  prompt: string;
  mode: AIGenerationMode;
  ids: string[];
  stats: RunStats | null;
}

/** Registered by the generation runner, which owns the canvas side. */
export interface RunControls {
  send(): void;
  pause(): void;
  resume(): void;
  skip(): void;
  cancel(): void;
  replay(): void;
  undo(): void;
}

export const WAKING_MS = 450;
export const DONE_MS = 700;
export const ERROR_FACE_MS = 1000;
export const RETURN_MS = 450;

interface ComposerState {
  apiKey: string;
  model: string;
  quality: GenerationQualityMode;
  prompt: string;
  mode: AIGenerationMode;
  /** The output picker (diagram mode only). */
  output: OutputKind;
  attachments: PromptAttachment[];
  /** The prompt being drawn, shown in the bar while generating. */
  runPrompt: string;
  /** Gemini refused the key on the last run or key check (red status dot). */
  keyRejected: boolean;
  prefs: AIConstructionPreferences;
  prefsLoaded: boolean;

  /** The bar is showing the inline key entry instead of the prompt. */
  keyMode: boolean;
  /** Send was pressed without a key: send once a key is saved. */
  pendingSend: boolean;

  phase: PipPhase;
  busy: boolean;
  card: { id: string; rect: SceneRect } | null;
  /** Bumps on every card start (pencil wiggle, hatch flash). */
  cardSeq: number;
  progress: { done: number; total: number };
  /** Bar message after a failed run; cleared when the user types or retries. */
  error: string | null;
  /** Esc pressed during a run: the bar asks "Stop drawing?". */
  confirmStop: boolean;
  lastRun: LastRun | null;
  /** Bumps to ask the bar to focus its input. */
  focusNonce: number;
  controls: RunControls | null;

  setApiKey(key: string): void;
  clearKey(): void;
  setModel(model: string): void;
  setQuality(quality: GenerationQualityMode): void;
  setPrompt(prompt: string): void;
  setMode(mode: AIGenerationMode): void;
  setOutput(output: OutputKind): void;
  addAttachment(file: Omit<PromptAttachment, "id">): void;
  removeAttachment(id: string): void;
  setKeyRejected(rejected: boolean): void;
  openKeyMode(opts?: { pendingSend?: boolean }): void;
  closeKeyMode(): void;
  requestFocus(): void;
  /** Prefill the bar (and optionally a mode) and focus it, e.g. from the selection bar. */
  prefill(prompt: string | undefined, mode?: AIGenerationMode): void;
  editLastPrompt(): void;
  setConfirmStop(on: boolean): void;
  loadPrefs(): Promise<void>;
  updatePrefs(patch: Partial<AIConstructionPreferences>): void;
  setControls(controls: RunControls | null): void;

  /** Forwards a run's events into Pip's state; returns the unsubscribe. */
  bindRun(emitter: GenerationEmitter): () => void;
  /** A run ended without onDone/onError (cancelled). */
  endCancelled(ids: string[]): void;
  setLastRun(run: LastRun | null): void;
}

/** Strips quotes and whitespace people paste with a key. */
export function sanitizeKey(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, "").trim();
}

/** Format check before the network test: non-empty, no spaces. */
export function isPlausibleKey(raw: string): boolean {
  const k = sanitizeKey(raw);
  return k.length > 0 && !/\s/.test(k);
}

/** "•••• 4F2a" */
export function maskKey(key: string): string {
  return `•••• ${key.slice(-4)}`;
}

let phaseTimers: ReturnType<typeof setTimeout>[] = [];
function clearPhaseTimers() {
  for (const t of phaseTimers) clearTimeout(t);
  phaseTimers = [];
}
function later(ms: number, fn: () => void) {
  phaseTimers.push(setTimeout(fn, ms));
}

export const useComposer = create<ComposerState>((set, get) => {
  /** done/error/cancel all end the same way: Pip flies back, then "/" returns. */
  const returnToBar = (afterMs: number) => {
    later(afterMs, () => {
      set({ phase: "returning", card: null });
      later(RETURN_MS, () => set({ phase: "idle" }));
    });
  };

  return {
    apiKey: "",
    model: AI_PROVIDERS.gemini.defaultModel,
    quality: "fast",
    prompt: "",
    mode: "diagram",
    output: "diagram",
    attachments: [],
    runPrompt: "",
    keyRejected: false,
    prefs: DEFAULT_CONSTRUCTION_PREFS,
    prefsLoaded: false,
    keyMode: false,
    pendingSend: false,
    phase: "idle",
    busy: false,
    card: null,
    cardSeq: 0,
    progress: { done: 0, total: 0 },
    error: null,
    confirmStop: false,
    lastRun: null,
    focusNonce: 0,
    controls: null,

    setApiKey: (key) => set({ apiKey: sanitizeKey(key), keyRejected: false }),
    clearKey: () => set({ apiKey: "", pendingSend: false, keyRejected: false }),
    setModel: (model) => set({ model: model.trim() }),
    setQuality: (quality) => set({ quality }),
    setPrompt: (prompt) => set((s) => ({ prompt, error: prompt && s.error && !s.busy ? null : s.error })),
    setMode: (mode) => set({ mode }),
    setOutput: (output) => set({ output, mode: "diagram" }),
    addAttachment: (file) =>
      set((s) => ({ attachments: [...s.attachments, { ...file, id: `${Date.now()}-${s.attachments.length}` }] })),
    removeAttachment: (id) => set((s) => ({ attachments: s.attachments.filter((a) => a.id !== id) })),
    setKeyRejected: (keyRejected) => set({ keyRejected }),
    openKeyMode: (opts) => set({ keyMode: true, pendingSend: opts?.pendingSend ?? false }),
    closeKeyMode: () => set((s) => ({ keyMode: false, pendingSend: false, focusNonce: s.focusNonce + 1 })),
    requestFocus: () => set((s) => ({ focusNonce: s.focusNonce + 1 })),
    prefill: (prompt, mode) =>
      set((s) => ({
        prompt: prompt ?? s.prompt,
        mode: mode ?? s.mode,
        focusNonce: s.focusNonce + 1,
      })),
    editLastPrompt: () =>
      set((s) => (s.lastRun ? { prompt: s.lastRun.prompt, mode: s.lastRun.mode, focusNonce: s.focusNonce + 1 } : {})),
    setConfirmStop: (confirmStop) => set({ confirmStop }),
    loadPrefs: async () => {
      if (get().prefsLoaded) return;
      const prefs = await loadConstructionPrefs();
      set({ prefs, prefsLoaded: true });
    },
    updatePrefs: (patch) => {
      const prefs = { ...get().prefs, ...patch };
      set({ prefs });
      void saveConstructionPrefs(prefs);
    },
    setControls: (controls) => set({ controls }),

    bindRun: (emitter) =>
      emitter.on({
        onStart: () => {
          clearPhaseTimers();
          set({
            busy: true,
            phase: "waking",
            card: null,
            progress: { done: 0, total: 0 },
            error: null,
            confirmStop: false,
          });
          later(WAKING_MS, () => {
            if (get().phase === "waking") set({ phase: "thinking" });
          });
        },
        onModelResponse: ({ cards }) => set((s) => ({ progress: { ...s.progress, total: cards } })),
        onCardStart: (id, rect, p) =>
          set((s) => ({
            phase: s.phase === "paused" ? "paused" : "drawing",
            card: { id, rect },
            cardSeq: s.cardSeq + 1,
            progress: { done: p.index - 1, total: p.total },
          })),
        onCardDone: (_id, p) => set({ progress: { done: p.index, total: p.total } }),
        onPause: () => set({ phase: "paused" }),
        onResume: () => set((s) => ({ phase: s.card ? "drawing" : "thinking" })),
        onDone: () => {
          clearPhaseTimers();
          set((s) => ({ busy: false, phase: "done", confirmStop: false, progress: { done: s.progress.total, total: s.progress.total } }));
          returnToBar(DONE_MS);
        },
        onError: (err) => {
          clearPhaseTimers();
          set({
            busy: false,
            phase: "error",
            confirmStop: false,
            error: describeGenerationError(err),
            keyRejected: classifyGenerationError(err) === "invalid_key",
          });
          returnToBar(ERROR_FACE_MS);
        },
      }),

    endCancelled: (ids) => {
      clearPhaseTimers();
      set((s) => ({
        busy: false,
        confirmStop: false,
        phase: s.phase === "idle" ? "idle" : "returning",
        card: null,
        lastRun: ids.length && s.lastRun ? { ...s.lastRun, ids, stats: null } : s.lastRun,
      }));
      if (get().phase === "returning") later(RETURN_MS, () => set({ phase: "idle" }));
    },
    setLastRun: (lastRun) => set({ lastRun }),
  };
});

/** True while Pip is on stage (from the send to the moment it is back in the bar). */
export function isPipActive(phase: PipPhase): boolean {
  return phase !== "idle";
}
