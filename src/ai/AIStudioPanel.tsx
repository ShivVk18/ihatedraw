"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  FastForward,
  KeyRound,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Undo2,
  Wand2,
  X,
} from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  AI_PROVIDERS,
  isHigherLatencyModel,
  useBYOKStore,
  type AIProviderId,
  type GenerationQualityMode,
} from "./key-store";
import { AIProviderError, streamStructuredDiagram } from "./providers";
import { classifyPromptIntent } from "./commands/local-parser";
import { summarizeElementsForAI, type AIStage } from "./compiler";
import { createDiagramId, findAvailableDiagramOrigin } from "./diagram-placement";
import { type AICursorState, type ConstructionStatus } from "./construction-controller";
import { StreamingConstructionSession } from "./streaming-session";
import { GenerationMetricsTracker, type GenerationMetricsSnapshot } from "./perf-metrics";
import {
  DEFAULT_CONSTRUCTION_PREFS,
  isReducedMotionActive,
  loadConstructionPrefs,
  saveConstructionPrefs,
  type AIConstructionPreferences,
  type ConstructionSpeed,
  type ConstructionStyle,
} from "./construction-prefs";
import type { AIGenerationMode } from "./schema";

const STAGE_LABELS: Record<Exclude<AIStage, "idle" | "done" | "error" | "cancelled">, string> = {
  understanding: "Understanding prompt…",
  structuring: "Structuring diagram…",
  layout: "Calculating layout…",
  nodes: "Creating nodes…",
  connectors: "Drawing connectors…",
  labels: "Rendering labels…",
  finalizing: "Finalizing…",
};

const CREATE_MODES: Array<{ id: AIGenerationMode; label: string }> = [
  { id: "diagram", label: "Diagram" },
  { id: "flowchart", label: "Flowchart" },
  { id: "mindmap", label: "Mindmap" },
  { id: "illustration", label: "Illustration" },
];

const CONTEXT_MODES: Array<{ id: AIGenerationMode; label: string }> = [
  { id: "edit", label: "Edit" },
  { id: "expand", label: "Expand" },
  { id: "restyle", label: "Restyle" },
  { id: "explain", label: "Explain" },
];

export interface AIStudioPanelProps {
  open: boolean;
  initialMode?: AIGenerationMode;
  initialPrompt?: string;
  selectedElements: readonly ExcalidrawElement[];
  existingElements?: readonly ExcalidrawElement[];
  onClose: () => void;
  onApplyElements?: (elements: ExcalidrawElement[], mode?: "append" | "replace_selected") => void;
  onUpsertElements: (elements: ExcalidrawElement[]) => void;
  onCommitElements?: (elements: ExcalidrawElement[]) => void;
  onExecuteCommandPrompt?: (prompt: string) => Promise<boolean>;
  onBeforeAiMutate?: () => void;
  onRemoveElementsById: (ids: string[]) => void;
  onCursorUpdate: (cursor: AICursorState) => void;
  onAwarenessBroadcast?: (cursor: { x: number; y: number; action: string } | null) => void;
  onEditGenerated?: (ids: string[]) => void;
}

export function AIStudioPanel({
  open,
  initialMode,
  initialPrompt,
  selectedElements,
  existingElements = [],
  onClose,
  onUpsertElements,
  onCommitElements,
  onExecuteCommandPrompt,
  onBeforeAiMutate,
  onRemoveElementsById,
  onCursorUpdate,
  onAwarenessBroadcast,
  onEditGenerated,
}: AIStudioPanelProps) {
  const {
    activeProvider,
    keys,
    models,
    customBaseUrl,
    setActiveProvider,
    setKey,
    setModel,
    setCustomBaseUrl,
    clearAllKeys,
  } = useBYOKStore();

  const [mode, setMode] = useState<AIGenerationMode>(initialMode ?? "diagram");
  const [qualityMode, setQualityMode] = useState<GenerationQualityMode>("fast");
  const [prompt, setPrompt] = useState(initialPrompt ?? "");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefs, setPrefs] = useState<AIConstructionPreferences>(DEFAULT_CONSTRUCTION_PREFS);
  const [stage, setStage] = useState<AIStage>("idle");
  const [constructionStatus, setConstructionStatus] = useState<ConstructionStatus>("idle");
  const [constructionAction, setConstructionAction] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [lastGeneratedIds, setLastGeneratedIds] = useState<string[]>([]);
  const [metricsSnapshot, setMetricsSnapshot] = useState<GenerationMetricsSnapshot | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sessionRef = useRef<StreamingConstructionSession | null>(null);

  useEffect(() => {
    void loadConstructionPrefs().then(setPrefs);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      sessionRef.current?.cancel();
    };
  }, []);

  if (!open) return null;

  const updatePrefs = (patch: Partial<AIConstructionPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      void saveConstructionPrefs(next);
      return next;
    });
  };

  const currentKey = keys[activeProvider];
  const currentModel = models[activeProvider];
  const providerPreset = AI_PROVIDERS[activeProvider];
  const isConstructing = constructionStatus === "running" || constructionStatus === "paused";
  const isBusy =
    (stage !== "idle" && stage !== "done" && stage !== "error" && stage !== "cancelled") || isConstructing;

  const handleGenerate = async () => {
    if (!prompt.trim() && mode !== "explain") return;

    // Route natural-language edit commands through CanvasCommandExecutor; never regenerate for edits
    if (prompt.trim() && (mode === "edit" || classifyPromptIntent(prompt) === "EDIT_COMMAND")) {
      if (onExecuteCommandPrompt) {
        const handled = await onExecuteCommandPrompt(prompt.trim());
        if (handled) {
          setErrorMsg(null);
          setStage("done");
          setConstructionStatus("idle");
          setPrompt("");
          return;
        }
      }
      if (classifyPromptIntent(prompt) === "EDIT_COMMAND") {
        setErrorMsg(
          "Could not resolve that edit command on the current canvas. Select the target node or specify its exact name; existing diagram was not modified.",
        );
        setStage("error");
        setConstructionStatus("idle");
        return;
      }
    }

    if (activeProvider !== "custom" && !currentKey.trim()) {
      setSettingsOpen(true);
      setErrorMsg(`Add your ${providerPreset.label} API key to continue.`);
      setStage("error");
      return;
    }

    abortRef.current?.abort();
    sessionRef.current?.cancel();
    const abort = new AbortController();
    abortRef.current = abort;

    setErrorMsg(null);
    setExplanation(null);
    setMetricsSnapshot(null);
    setConstructionStatus("running");
    setConstructionAction("Planning diagram…");
    setStage("understanding");

    const metrics = new GenerationMetricsTracker();
    const isCreationMode =
      mode === "diagram" || mode === "flowchart" || mode === "mindmap" || mode === "illustration";
    // Save a recovery snapshot before any AI canvas mutation; never pre-delete selected diagrams.
    onBeforeAiMutate?.();

    const origin = isCreationMode ? findAvailableDiagramOrigin(existingElements) : undefined;
    const diagramId = createDiagramId();

    const session = new StreamingConstructionSession(
      mode,
      prefs,
      isReducedMotionActive(prefs),
      {
        onUpsertElements: (batch) => {
          onUpsertElements(batch);
        },
        onCommitElements: (finalBatch) => {
          onCommitElements?.(finalBatch);
        },
        onRemoveElements: onRemoveElementsById,
        onCursorUpdate,
        onAwarenessBroadcast,
        onExplanation: (text) => setExplanation(text),
        onStatusChange: (status, actionLabel) => {
          setConstructionStatus(status);
          setConstructionAction(actionLabel ?? "");
          if (status === "completed") {
            setLastGeneratedIds(session.getConstructedIds());
            setMetricsSnapshot(metrics.snapshot());
            setStage("done");
          }
          if (status === "cancelled") {
            setLastGeneratedIds(session.getConstructedIds());
            setStage("cancelled");
          }
        },
      },
      { qualityMode, metrics, origin, diagramId },
    );
    sessionRef.current = session;

    try {
      const contextSummary =
        !isCreationMode && selectedElements.length > 0
          ? summarizeElementsForAI(selectedElements)
          : undefined;

      setStage("nodes");
      await streamStructuredDiagram(
        {
          provider: activeProvider,
          apiKey: currentKey,
          model: currentModel,
          customBaseUrl,
          mode,
          qualityMode,
          prompt: prompt.trim() || "Explain these selected elements.",
          contextSummary,
          signal: abort.signal,
          metrics,
        },
        (event) => {
          session.enqueueEvent(event);
        },
      );
      session.markStreamCompleted();
    } catch (err) {
      // Preserve any valid objects already created before the failure.
      setLastGeneratedIds(session.getConstructedIds());
      if (err instanceof AIProviderError && err.code === "ABORTED") {
        session.cancel();
        setStage("cancelled");
        return;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        session.cancel();
        setStage("cancelled");
        return;
      }
      session.cancel();
      setErrorMsg(err instanceof Error ? err.message : "AI generation failed.");
      setStage("error");
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    sessionRef.current?.cancel();
    setStage("cancelled");
  };

  const handleUndoGenerated = () => {
    abortRef.current?.abort();
    sessionRef.current?.cancel();
    if (lastGeneratedIds.length === 0) return;
    onRemoveElementsById(lastGeneratedIds);
    setLastGeneratedIds([]);
    setConstructionStatus("idle");
    setStage("idle");
  };

  return (
    <section
      aria-label="AI Create"
      data-testid="ai-studio-panel"
      className="pointer-events-auto absolute top-3 left-16 z-20 flex max-h-[calc(100vh-5.5rem)] w-[328px] max-w-[calc(100vw-5rem)] flex-col overflow-hidden rounded-xl border border-hairline bg-surface shadow-lift"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-hairline px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-md bg-brand-soft text-brand-ink">
            <Wand2 className="size-3.5" />
          </span>
          <div>
            <div className="text-[12.5px] font-semibold leading-tight">AI Create</div>
            <div className="text-[10.5px] text-muted-foreground">
              {providerPreset.label} · {currentModel}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={prefsOpen ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label="AI Construction settings"
            onClick={() => {
              setPrefsOpen((v) => !v);
              if (!prefsOpen) setSettingsOpen(false);
            }}
          >
            <SlidersHorizontal className="size-3.5" />
          </Button>
          <Button
            type="button"
            variant={settingsOpen ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label="BYOK settings"
            onClick={() => {
              setSettingsOpen((v) => !v);
              if (!settingsOpen) setPrefsOpen(false);
            }}
          >
            <KeyRound className={cn("size-3.5", currentKey ? "text-success" : "text-warning")} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Close AI Studio" onClick={onClose}>
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* AI Construction Preferences Drawer */}
      {prefsOpen && (
        <div className="max-h-[40vh] shrink-0 space-y-2.5 overflow-y-auto overflow-x-hidden border-b border-hairline bg-sunken/50 px-3.5 py-3 text-[11.5px]">
          <div className="font-semibold text-foreground">AI Construction</div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1 text-[10.5px] text-muted-foreground">Speed</div>
              <div className="grid grid-cols-3 gap-1">
                {(["slow", "normal", "fast"] as ConstructionSpeed[]).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => updatePrefs({ speed: sp })}
                    className={cn(
                      "h-6 rounded border text-[10.5px] capitalize",
                      prefs.speed === sp
                        ? "border-brand bg-brand-soft text-brand-ink"
                        : "border-hairline bg-surface text-muted-foreground",
                    )}
                  >
                    {sp}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1 text-[10.5px] text-muted-foreground">Style</div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: "cursor", label: "Cursor" },
                    { id: "progressive", label: "Fade" },
                    { id: "instant", label: "Instant" },
                  ] as Array<{ id: ConstructionStyle; label: string }>
                ).map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => updatePrefs({ style: st.id })}
                    className={cn(
                      "h-6 rounded border text-[10.5px]",
                      prefs.style === st.id
                        ? "border-brand bg-brand-soft text-brand-ink"
                        : "border-hairline bg-surface text-muted-foreground",
                    )}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 pt-0.5 text-[11px]">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={prefs.pauseBetweenSections}
                onChange={(e) => updatePrefs({ pauseBetweenSections: e.target.checked })}
                className="accent-[var(--brand)]"
              />
              <span>Section pauses</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={prefs.connectorAnimation}
                onChange={(e) => updatePrefs({ connectorAnimation: e.target.checked })}
                className="accent-[var(--brand)]"
              />
              <span>Connector anim</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={prefs.textReveal}
                onChange={(e) => updatePrefs({ textReveal: e.target.checked })}
                className="accent-[var(--brand)]"
              />
              <span>Text reveal</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={prefs.respectReducedMotion}
                onChange={(e) => updatePrefs({ respectReducedMotion: e.target.checked })}
                className="accent-[var(--brand)]"
              />
              <span>Reduced motion</span>
            </label>
          </div>
        </div>
      )}

      {/* BYOK Settings Drawer */}
      {settingsOpen && (
        <div className="max-h-[40vh] shrink-0 space-y-2.5 overflow-y-auto overflow-x-hidden border-b border-hairline bg-sunken/60 px-3.5 py-3 text-[12px]">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">Provider &amp; BYOK Key</span>
            <span className="inline-flex items-center gap-1 text-[10.5px] text-muted-foreground">
              <ShieldCheck className="size-3 text-success" /> In-memory only
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1">
            {(Object.keys(AI_PROVIDERS) as AIProviderId[]).map((pid) => (
              <button
                key={pid}
                type="button"
                onClick={() => setActiveProvider(pid)}
                className={cn(
                  "rounded-lg border px-2 py-1 text-left text-[11.5px] font-medium transition-colors",
                  activeProvider === pid
                    ? "border-brand bg-brand-soft text-brand-ink"
                    : "border-hairline bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {AI_PROVIDERS[pid].label}
              </button>
            ))}
          </div>

          {activeProvider === "custom" && (
            <div>
              <label className="mb-1 block text-[11px] text-muted-foreground">Base URL</label>
              <Input
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="h-8 text-[12px]"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] text-muted-foreground">Model</label>
            {providerPreset.models.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {providerPreset.models.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setModel(activeProvider, m)}
                    className={cn(
                      "rounded-md border px-1.5 py-0.5 text-[10.5px] transition-colors",
                      currentModel === m
                        ? "border-brand bg-brand-soft text-brand-ink"
                        : "border-hairline bg-surface text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            ) : (
              <Input
                value={currentModel}
                onChange={(e) => setModel(activeProvider, e.target.value)}
                placeholder="Model identifier"
                className="h-8 text-[12px]"
              />
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="text-[11px] text-muted-foreground">API Key</label>
              {currentKey && (
                <button
                  type="button"
                  onClick={clearAllKeys}
                  className="text-[10.5px] text-destructive hover:underline"
                >
                  Clear keys
                </button>
              )}
            </div>
            <Input
              type="password"
              autoComplete="off"
              value={currentKey}
              onChange={(e) => setKey(activeProvider, e.target.value)}
              placeholder={providerPreset.placeholder}
              className="h-8 text-[12px]"
            />
          </div>
        </div>
      )}

      {/* Mode Pills + Fast/Detailed toggle */}
      <div className="shrink-0 space-y-2 px-3.5 pt-3">
        <div className="flex flex-wrap gap-1">
          {CREATE_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                mode === m.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-sunken text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="inline-flex rounded-md border border-hairline bg-sunken/50 p-0.5">
            {(["fast", "detailed"] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQualityMode(q)}
                className={cn(
                  "rounded px-2 py-0.5 text-[10.5px] font-medium capitalize transition-colors",
                  qualityMode === q
                    ? "bg-surface text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {q}
              </button>
            ))}
          </div>
          {isHigherLatencyModel(currentModel) && (
            <span className="truncate text-[10px] text-warning" title="Reasoning/large model may increase first-token latency">
              Higher-latency model
            </span>
          )}
        </div>

        {selectedElements.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-sunken/70 p-1">
            <span className="px-1.5 text-[10.5px] font-medium text-muted-foreground">
              {selectedElements.length} selected:
            </span>
            {CONTEXT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={cn(
                  "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                  mode === m.id
                    ? "bg-brand-soft text-brand-ink"
                    : "text-muted-foreground hover:bg-surface hover:text-foreground",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Scrollable Prompt & Status Body */}
      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overflow-x-hidden p-3.5">
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void handleGenerate();
            }
          }}
          rows={4}
          placeholder={
            mode === "mindmap"
              ? "Describe a central topic and branches…"
              : mode === "flowchart"
                ? "Describe steps, decisions, and outcomes…"
                : mode === "explain"
                  ? "Optional question about the selected diagram…"
                  : "Describe the diagram you want to create…"
          }
          className="max-h-[200px] min-h-[84px] resize-none overflow-y-auto [field-sizing:fixed] text-[12.5px]"
        />

        {/* Real stage-driven progress & construction playback controls */}
        {isBusy && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-hairline bg-sunken/70 px-2.5 py-2 text-[11.5px]">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground">
              <Loader2 className={cn("size-3.5 shrink-0 text-brand", constructionStatus !== "paused" && "animate-spin")} />
              <span className="truncate">
                {isConstructing && constructionAction
                  ? constructionAction
                  : STAGE_LABELS[stage as Exclude<AIStage, "idle" | "done" | "error" | "cancelled">]}
              </span>
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {constructionStatus === "running" && (
                <button
                  type="button"
                  aria-label="Pause construction"
                  onClick={() => sessionRef.current?.pause()}
                  className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-surface hover:text-foreground"
                >
                  <Pause className="size-3" />
                </button>
              )}
              {constructionStatus === "paused" && (
                <button
                  type="button"
                  aria-label="Resume construction"
                  onClick={() => sessionRef.current?.resume()}
                  className="grid size-6 place-items-center rounded text-brand-ink hover:bg-brand-soft"
                >
                  <Play className="size-3" />
                </button>
              )}
              {isConstructing && (
                <button
                  type="button"
                  aria-label="Skip animation"
                  onClick={() => sessionRef.current?.skip()}
                  className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-surface hover:text-foreground"
                >
                  <FastForward className="size-3" />
                </button>
              )}
              <button
                type="button"
                onClick={handleCancel}
                className="px-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {stage === "error" && errorMsg && (
          <div className="flex items-start justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-2 text-[11.5px] text-destructive">
            <span className="flex items-start gap-1.5">
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{errorMsg}</span>
            </span>
            <button
              type="button"
              onClick={() => void handleGenerate()}
              className="shrink-0 font-medium underline"
            >
              Retry
            </button>
          </div>
        )}

        {explanation && (
          <div className="max-h-40 overflow-y-auto rounded-lg border border-hairline bg-sunken/60 p-2.5 text-[12px] leading-relaxed text-foreground">
            {explanation}
          </div>
        )}
      </div>

      {/* Sticky Action Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-hairline bg-surface px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {lastGeneratedIds.length > 0 && !isBusy && (
              <>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    if (lastGeneratedIds.length > 0) onRemoveElementsById(lastGeneratedIds);
                    void handleGenerate();
                  }}
                >
                  <RotateCcw className="size-3" /> Replay
                </Button>
                <Button type="button" variant="ghost" size="xs" onClick={handleUndoGenerated}>
                  <Undo2 className="size-3" /> Undo
                </Button>
                {onEditGenerated && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => onEditGenerated(lastGeneratedIds)}
                  >
                    Edit
                  </Button>
                )}
                <Button type="button" variant="ghost" size="xs" onClick={() => void handleGenerate()}>
                  <RefreshCw className="size-3" />
                </Button>
              </>
            )}
            {stage === "done" && lastGeneratedIds.length === 0 && !explanation && (
              <span className="inline-flex items-center gap-1 text-[11px] text-success">
                <Check className="size-3" /> Done
              </span>
            )}
            {stage === "done" && metricsSnapshot?.time_to_first_visible_node !== null && metricsSnapshot && (
              <span className="type-meta text-[10px] text-muted-foreground">
                1st node {metricsSnapshot.time_to_first_visible_node}ms · Total {metricsSnapshot.total_generation_time ?? 0}ms
              </span>
            )}
          </div>

          <Button
            type="button"
            variant="brand"
            size="sm"
            disabled={isBusy || (!prompt.trim() && mode !== "explain")}
            onClick={() => void handleGenerate()}
          >
            <Wand2 className="size-3.5" />
            {isBusy ? "Generating…" : "Generate"}
          </Button>
        </div>
    </section>
  );
}
