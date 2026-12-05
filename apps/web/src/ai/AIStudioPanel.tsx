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
import type { CanvasElement } from "@outpost/core/canvas-types";
import { Button } from "@outpost/ui/components/button";
import { Textarea } from "@outpost/ui/components/textarea";
import { Input } from "@outpost/ui/components/input";
import { cn } from "@outpost/ui/lib/utils";
import {
  AI_PROVIDERS,
  ENABLED_AI_PROVIDERS,
  isHigherLatencyModel,
  resolveModelForQuality,
  useBYOKStore,
  type AIProviderId,
  type GenerationQualityMode,
} from "./key-store";
import { AIProviderError, streamStructuredDiagram } from "@outpost/ai/providers";
import { notify, notifyError } from "@/lib/notifications";
import { summarizeElementsForAI, type AIStage } from "@outpost/ai/compiler";
import { createDiagramId, findAvailableDiagramOrigin } from "@outpost/ai/diagram-placement";
import { type AICursorState, type ConstructionStatus } from "@outpost/ai/construction-controller";
import { StreamingConstructionSession } from "@outpost/ai/streaming-session";
import { GenerationMetricsTracker, type GenerationMetricsSnapshot } from "@outpost/ai/perf-metrics";
import {
  DEFAULT_CONSTRUCTION_PREFS,
  isReducedMotionActive,
  loadConstructionPrefs,
  saveConstructionPrefs,
  type AIConstructionPreferences,
  type ConstructionSpeed,
  type ConstructionStyle,
} from "./construction-prefs";
import type { AIGenerationMode } from "@outpost/ai/schema";
import { generateDiagramSpec } from "@outpost/ai/diagram-model";
import { layoutDiagram } from "@outpost/ai/layout";
import { renderDiagram, type RenderedDiagram } from "@outpost/ai/render";
import { DiagramDrawSession, cloneRenderForReplay } from "@outpost/ai/diagram-session";

/** What the playback controls drive: legacy streaming or the v2 diagram session. */
interface PlayableSession {
  pause(): void;
  resume(): void;
  skip(): void;
  cancel(): void;
}

const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

const STAGE_LABELS: Record<Exclude<AIStage, "idle" | "done" | "error" | "cancelled">, string> = {
  understanding: "Understanding prompt…",
  structuring: "Structuring diagram…",
  layout: "Calculating layout…",
  nodes: "Creating nodes…",
  connectors: "Drawing connectors…",
  labels: "Rendering labels…",
  finalizing: "Finalizing…",
};

export interface AIStudioPanelProps {
  open: boolean;
  initialMode?: AIGenerationMode;
  initialPrompt?: string;
  selectedElements: readonly CanvasElement[];
  existingElements?: readonly CanvasElement[];
  onClose: () => void;
  onApplyElements?: (elements: CanvasElement[], mode?: "append" | "replace_selected") => void;
  onUpsertElements: (elements: CanvasElement[], opts?: { follow?: boolean }) => void;
  onCommitElements?: (elements: CanvasElement[]) => void;
  /** Frames the camera on a diagram that is being drawn. */
  onFrameElements?: (elements: CanvasElement[]) => void;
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
  onFrameElements,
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

  const mode: AIGenerationMode = initialMode ?? "diagram";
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
  const sessionRef = useRef<PlayableSession | null>(null);
  /** Last v2 render, so Replay re-animates it without another model call. */
  const lastRenderRef = useRef<RenderedDiagram | null>(null);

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
  const effectiveModel = resolveModelForQuality(activeProvider, currentModel, qualityMode);
  const providerPreset = AI_PROVIDERS[activeProvider];
  const isConstructing = constructionStatus === "running" || constructionStatus === "paused";
  const isBusy =
    (stage !== "idle" && stage !== "done" && stage !== "error" && stage !== "cancelled") || isConstructing;

  /** Runs a draw session over a rendered diagram (fresh run or Replay). */
  const playRendered = (
    rendered: RenderedDiagram,
    metrics: GenerationMetricsTracker | null,
    onDone?: () => void,
  ) => {
    const session = new DiagramDrawSession(rendered, prefs, isReducedMotionActive(prefs), {
      onUpsert: (batch) => onUpsertElements(batch, { follow: false }),
      onCommit: (els) => onCommitElements?.(els),
      onFrame: (els) => onFrameElements?.(els),
      onCursor: onCursorUpdate,
      onAwareness: onAwarenessBroadcast,
      onFirstNode: () => metrics?.markFirstVisibleNode(),
      onStatus: (status, label) => {
        setConstructionStatus(status);
        setConstructionAction(label ?? "");
        if (status === "completed") {
          setLastGeneratedIds(session.getAllIds());
          if (metrics) setMetricsSnapshot(metrics.finish());
          setStage("done");
          onDone?.();
        }
        if (status === "cancelled") {
          setLastGeneratedIds(session.getDrawnIds());
          setStage("cancelled");
        }
      },
    });
    sessionRef.current = session;
    session.start();
  };

  /**
   * Diagram spec v2: model → JSON spec → repair → ELK layout → render →
   * skeleton + step-by-step drawing. The model only decides what is drawn.
   */
  const runDiagramPipeline = async (abort: AbortController, metrics: GenerationMetricsTracker) => {
    const origin = findAvailableDiagramOrigin(existingElements);
    const diagramId = createDiagramId();
    const model = effectiveModel;

    setStage("structuring");
    setConstructionAction(qualityMode === "detailed" ? "Designing (detailed)…" : "Designing…");
    const { spec, timings } = await generateDiagramSpec({
      provider: activeProvider,
      apiKey: currentKey,
      model,
      quality: qualityMode,
      prompt: prompt.trim(),
      customBaseUrl,
      signal: abort.signal,
    });
    metrics.markModelCompleted();
    if (abort.signal.aborted) return;

    setStage("layout");
    const t0 = nowMs();
    const layout = await layoutDiagram(spec, origin);
    const layoutMs = nowMs() - t0;
    metrics.addLayoutTime(layoutMs);
    if (abort.signal.aborted) return;

    const t1 = nowMs();
    const rendered = renderDiagram(layout, diagramId);
    const renderMs = nowMs() - t1;
    lastRenderRef.current = rendered;

    setStage("nodes");
    playRendered(rendered, metrics, () => {
      const snap = metrics.snapshot();
      console.info("[sketchai] diagram generated", {
        model,
        quality: qualityMode,
        attempts: timings.attempts,
        modelMs: Math.round(timings.modelMs),
        parseMs: Math.round(timings.parseMs),
        layoutMs: Math.round(layoutMs),
        renderMs: Math.round(renderMs),
        firstNodeMs: snap.time_to_first_visible_node,
        totalMs: snap.total_generation_time,
        nodes: spec.nodes.length,
        groups: spec.groups.length,
        edges: spec.edges.length,
        layout: layout.variant,
      });
    });
  };

  const handleReplay = () => {
    const last = lastRenderRef.current;
    if (!last || lastGeneratedIds.length === 0) {
      void handleGenerate();
      return;
    }
    sessionRef.current?.cancel();
    // Hide the current drawing (not an undo step), then draw it again.
    // Versions must beat whatever the user's edits since then produced.
    const ids = new Set(last.elements.map((el) => el.id));
    const current = Math.max(0, ...existingElements.filter((el) => ids.has(el.id)).map((el) => el.version));
    const replay = cloneRenderForReplay(last, current + 2);
    onUpsertElements(
      replay.elements.map((el) => ({ ...el, isDeleted: true, version: el.version - 1 })),
      { follow: false },
    );
    setErrorMsg(null);
    setMetricsSnapshot(null);
    playRendered(replay, null);
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      notify.warning("Enter a prompt", {
        id: "ai-empty-prompt",
        description: "Describe the diagram you want SketchAI to create.",
      });
      return;
    }

    if (activeProvider !== "custom" && !currentKey.trim()) {
      setSettingsOpen(true);
      const msg = `Add your ${providerPreset.label} API key to continue.`;
      setErrorMsg(msg);
      setStage("error");
      notify.error("API key required", {
        id: "ai-missing-key",
        description: msg,
      });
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
    // Save a recovery snapshot (and the undo checkpoint for this run) before
    // any AI canvas mutation; never pre-delete selected diagrams.
    onBeforeAiMutate?.();

    if (mode === "diagram") {
      try {
        await runDiagramPipeline(abort, metrics);
      } catch (err) {
        sessionRef.current?.cancel();
        if (
          (err instanceof AIProviderError && err.code === "ABORTED") ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          setConstructionStatus("cancelled");
          setStage("cancelled");
          return;
        }
        const message = err instanceof Error ? err.message : "AI generation failed.";
        setConstructionStatus("idle");
        setErrorMsg(message);
        setStage("error");
        notifyError(err, "AI diagram generation failed");
      }
      return;
    }

    const origin = isCreationMode ? findAvailableDiagramOrigin(existingElements) : undefined;
    const diagramId = createDiagramId();

    lastRenderRef.current = null;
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
          model: effectiveModel,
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
      const message = err instanceof Error ? err.message : "AI generation failed.";
      setErrorMsg(message);
      setStage("error");
      notifyError(err, "AI diagram generation failed");
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    sessionRef.current?.cancel();
    setStage("cancelled");
    notify.info("Generation cancelled", { id: "ai-generation-cancelled" });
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
      className="pointer-events-auto absolute top-3 left-[80px] z-20 flex max-h-[calc(100%-120px)] w-[340px] max-w-[calc(100%-96px)] flex-col overflow-hidden rounded-[20px] border border-line bg-panel shadow-lift"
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
              {providerPreset.label} · {effectiveModel}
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

          <div className="flex flex-wrap gap-1">
            {ENABLED_AI_PROVIDERS.map((pid: AIProviderId) => (
              <button
                key={pid}
                type="button"
                onClick={() => setActiveProvider(pid)}
                className={cn(
                  "rounded-lg border px-2.5 py-1 text-left text-[11.5px] font-medium transition-colors",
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

      {/* Fast/Detailed toggle */}
      <div className="shrink-0 px-3.5 pt-3">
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
                    if (lastRenderRef.current) {
                      handleReplay();
                      return;
                    }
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
