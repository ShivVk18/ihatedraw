"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { Button } from "@sketchdoc/ui/components/button";
import { Textarea } from "@sketchdoc/ui/components/textarea";
import { Input } from "@sketchdoc/ui/components/input";
import { cn } from "@sketchdoc/ui/lib/utils";
import {
  AI_PROVIDERS,
  ENABLED_AI_PROVIDERS,
  isHigherLatencyModel,
  resolveModelForQuality,
  useBYOKStore,
  type AIProviderId,
  type GenerationQualityMode,
} from "./key-store";
import { AIProviderError, streamStructuredDiagram } from "@sketchdoc/ai/providers";
import { notify, notifyError } from "@/lib/notifications";
import { summarizeElementsForAI, type AIStage } from "@sketchdoc/ai/compiler";
import { createDiagramId, findAvailableDiagramOrigin } from "@sketchdoc/ai/diagram-placement";
import {
  animateInsert,
  createFixtureTransport,
  createGeminiTransport,
  DIAGRAM_STEP_MS,
  DiagramGenerationError,
  generateDiagram,
  layoutDiagram,
  placeDiagram,
  prepareReplay,
  toCanvasElements,
  type ModelTransport,
  type RenderedDiagram,
} from "@sketchdoc/ai/diagram";
import { buildAgentContext } from "@sketchdoc/core/context";
import { useCanvasHandle } from "@sketchdoc/canvas-kit/handle-provider";
import { toDiagramPort } from "@sketchdoc/canvas-kit/diagram-port";
import { useLabels } from "@sketchdoc/ui/labels";
import { canvasTheme } from "@sketchdoc/ui/tokens";
import { useProfile } from "@/features/profile/store";
import { type AICursorState, type ConstructionStatus } from "@sketchdoc/ai/construction-controller";
import { StreamingConstructionSession } from "@sketchdoc/ai/streaming-session";
import { GenerationMetricsTracker, type GenerationMetricsSnapshot } from "@sketchdoc/ai/perf-metrics";
import {
  DEFAULT_CONSTRUCTION_PREFS,
  isReducedMotionActive,
  loadConstructionPrefs,
  saveConstructionPrefs,
  type AIConstructionPreferences,
  type ConstructionSpeed,
  type ConstructionStyle,
} from "./construction-prefs";
import type { AIGenerationMode } from "@sketchdoc/ai/schema";

/**
 * Test hook: when `window.__sketchdocDiagramFixture` holds canned model
 * responses, the diagram engine replays them instead of calling Gemini
 * (A's createFixtureTransport; used by the E2E suite, ADR-020).
 */
function fixtureTransport(): ModelTransport | null {
  // Compiled out unless the E2E build sets NEXT_PUBLIC_E2E=1.
  if (process.env.NEXT_PUBLIC_E2E !== "1") return null;
  const f = (globalThis as { __sketchdocDiagramFixture?: unknown }).__sketchdocDiagramFixture;
  return Array.isArray(f) && f.length > 0 ? createFixtureTransport(f.map(String)) : null;
}

const SPEED_STEP_MS = { slow: 140, normal: DIAGRAM_STEP_MS, fast: 40 } as const;

/** What the playback controls drive: legacy streaming or the v2 diagram session. */
interface PlayableSession {
  pause(): void;
  resume(): void;
  skip(): void;
  cancel(): void;
}

const STAGE_LABELS: Record<Exclude<AIStage, "idle" | "done" | "error" | "cancelled">, string> = {
  understanding: "Reading your request…",
  structuring: "Planning the diagram…",
  layout: "Arranging boxes…",
  nodes: "Adding boxes…",
  connectors: "Drawing arrows…",
  labels: "Writing labels…",
  finalizing: "Finishing…",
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
  /** Last diagram render, so Replay re-animates it without another model call. */
  const lastRenderRef = useRef<RenderedDiagram | null>(null);
  const handle = useCanvasHandle();
  const port = useMemo(() => (handle ? toDiagramPort(handle) : null), [handle]);
  const profile = useProfile((s) => s.profile);
  const labels = useLabels();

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

  /** Draws a rendered diagram through A's animateInsert over the canvas handle (fresh run or Replay). */
  const playRendered = (rendered: RenderedDiagram, metrics: GenerationMetricsTracker | null) => {
    if (!port) return;
    const session = animateInsert(port, rendered, {
      instant: prefs.style === "instant" || isReducedMotionActive(prefs),
      stepMs: SPEED_STEP_MS[prefs.speed] ?? DIAGRAM_STEP_MS,
      undoLabel: "SketchDoc diagram",
      onFirstCard: () => metrics?.markFirstVisibleNode(),
      onStatus: (status, label) => {
        setConstructionStatus(status);
        setConstructionAction(label ?? "");
      },
    });
    sessionRef.current = session;
    void session.done.then((result) => {
      if (sessionRef.current !== session) return;
      setLastGeneratedIds(result.ids);
      if (result.status === "completed") {
        if (metrics) setMetricsSnapshot(metrics.finish());
        setStage("done");
      } else {
        setStage("cancelled");
      }
    });
  };

  /**
   * A's engine (§7): generateDiagram → layoutDiagram → placeDiagram →
   * toCanvasElements → animateInsert. The model only decides what is drawn.
   */
  const runDiagramPipeline = async (abort: AbortController, metrics: GenerationMetricsTracker) => {
    if (!port) throw new Error("The board is still loading. Try again in a moment.");
    const transport = fixtureTransport() ?? createGeminiTransport({ apiKey: currentKey, model: effectiveModel });
    setStage("structuring");
    setConstructionAction(qualityMode === "detailed" ? "Designing (detailed)…" : "Designing…");
    const context = buildAgentContext({ board: { mode: labels.mode }, profile });
    const { diagram } = await generateDiagram(prompt.trim(), context, {
      transport,
      quality: qualityMode,
      signal: abort.signal,
    });
    metrics.markModelCompleted();
    if (abort.signal.aborted) return;

    setStage("layout");
    const t0 = performance.now();
    const graph = placeDiagram(await layoutDiagram(diagram), port.getSceneElements(), port.getViewport());
    metrics.addLayoutTime(performance.now() - t0);
    if (abort.signal.aborted) return;
    const rendered = toCanvasElements(graph, canvasTheme.light);
    lastRenderRef.current = rendered;
    setStage("nodes");
    playRendered(rendered, metrics);
  };

  const handleReplay = () => {
    const last = lastRenderRef.current;
    if (!last || !port || lastGeneratedIds.length === 0) {
      void handleGenerate();
      return;
    }
    sessionRef.current?.cancel();
    // Hide the current drawing (no undo entry), then draw it again.
    port.removeElements(last.elements.map((el) => el.id));
    setErrorMsg(null);
    setMetricsSnapshot(null);
    playRendered(prepareReplay(last, port.getSceneElements()), null);
  };

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      notify.warning("Enter a prompt", {
        id: "ai-empty-prompt",
        description: "Describe the diagram you want SketchDoc to make.",
      });
      return;
    }

    const fixture = mode === "diagram" && fixtureTransport() !== null;
    if (!fixture && activeProvider !== "custom" && !currentKey.trim()) {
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
    if (mode === "diagram") {
      // The run is one undo step (toDiagramPort); just clear the selection.
      handle?.select([]);
      try {
        await runDiagramPipeline(abort, metrics);
      } catch (err) {
        sessionRef.current?.cancel();
        if (
          (err instanceof DiagramGenerationError && err.code === "ABORTED") ||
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
        notifyError(err, "Couldn’t make the diagram");
      }
      return;
    }

    // Save a recovery snapshot (and the undo checkpoint for this run) before
    // any AI canvas mutation; never pre-delete selected diagrams.
    onBeforeAiMutate?.();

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
          prompt: prompt.trim() || "Explain the selected boxes.",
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
    if (handle && lastRenderRef.current) handle.removeElements(lastGeneratedIds);
    else onRemoveElementsById(lastGeneratedIds);
    setLastGeneratedIds([]);
    setConstructionStatus("idle");
    setStage("idle");
  };

  return (
    <section
      aria-label="Make a diagram"
      data-testid="ai-studio-panel"
      className="pointer-events-auto absolute top-3 left-[80px] z-20 flex max-h-[calc(100%-120px)] w-[340px] max-w-[calc(100%-96px)] flex-col overflow-hidden rounded-[20px] border border-border bg-panel shadow-lift"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-md bg-accent-soft text-accent-hover">
            <Wand2 className="size-3.5" />
          </span>
          <div>
            <div className="text-[12.5px] font-semibold leading-tight">Make a diagram</div>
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
            aria-label="Drawing settings"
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
            aria-label="Your AI key"
            onClick={() => {
              setSettingsOpen((v) => !v);
              if (!settingsOpen) setPrefsOpen(false);
            }}
          >
            <KeyRound className={cn("size-3.5", currentKey ? "text-success" : "text-warning")} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Close" onClick={onClose}>
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* AI Construction Preferences Drawer */}
      {prefsOpen && (
        <div className="max-h-[40vh] shrink-0 space-y-2.5 overflow-y-auto overflow-x-hidden border-b border-border bg-muted/50 px-3.5 py-3 text-[11.5px]">
          <div className="font-semibold text-foreground">Drawing settings</div>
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
                        ? "border-accent bg-accent-soft text-accent-hover"
                        : "border-border bg-panel text-muted-foreground",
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
                        ? "border-accent bg-accent-soft text-accent-hover"
                        : "border-border bg-panel text-muted-foreground",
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
                className="accent-[var(--accent)]"
              />
              <span>Section pauses</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={prefs.connectorAnimation}
                onChange={(e) => updatePrefs({ connectorAnimation: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              <span>Animate arrows</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={prefs.textReveal}
                onChange={(e) => updatePrefs({ textReveal: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              <span>Text reveal</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={prefs.respectReducedMotion}
                onChange={(e) => updatePrefs({ respectReducedMotion: e.target.checked })}
                className="accent-[var(--accent)]"
              />
              <span>Reduced motion</span>
            </label>
          </div>
        </div>
      )}

      {/* BYOK Settings Drawer */}
      {settingsOpen && (
        <div className="max-h-[40vh] shrink-0 space-y-2.5 overflow-y-auto overflow-x-hidden border-b border-border bg-muted/60 px-3.5 py-3 text-[12px]">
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
                    ? "border-accent bg-accent-soft text-accent-hover"
                    : "border-border bg-panel text-muted-foreground hover:text-foreground",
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
                        ? "border-accent bg-accent-soft text-accent-hover"
                        : "border-border bg-panel text-muted-foreground hover:text-foreground",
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
          <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5">
            {(["fast", "detailed"] as const).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => setQualityMode(q)}
                className={cn(
                  "rounded px-2 py-0.5 text-[10.5px] font-medium capitalize transition-colors",
                  qualityMode === q
                    ? "bg-panel text-foreground shadow-xs"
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
          aria-label="What should the diagram show?"
          className="max-h-[200px] min-h-[84px] resize-none overflow-y-auto [field-sizing:fixed] text-[12.5px]"
        />

        {/* Real stage-driven progress & construction playback controls */}
        {isBusy && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/70 px-2.5 py-2 text-[11.5px]">
            <span className="flex min-w-0 items-center gap-1.5 truncate text-foreground">
              <Loader2 className={cn("size-3.5 shrink-0 text-accent", constructionStatus !== "paused" && "animate-spin")} />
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
                  className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-panel hover:text-foreground"
                >
                  <Pause className="size-3" />
                </button>
              )}
              {constructionStatus === "paused" && (
                <button
                  type="button"
                  aria-label="Resume construction"
                  onClick={() => sessionRef.current?.resume()}
                  className="grid size-6 place-items-center rounded text-accent-hover hover:bg-accent-soft"
                >
                  <Play className="size-3" />
                </button>
              )}
              {isConstructing && (
                <button
                  type="button"
                  aria-label="Skip animation"
                  onClick={() => sessionRef.current?.skip()}
                  className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-panel hover:text-foreground"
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
          <div className="max-h-40 overflow-y-auto rounded-lg border border-border bg-muted/60 p-2.5 text-[12px] leading-relaxed text-foreground">
            {explanation}
          </div>
        )}
      </div>

      {/* Sticky Action Footer */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-panel px-3.5 py-2.5">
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
