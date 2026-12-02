"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { AI_PROVIDERS, useBYOKStore, type AIProviderId } from "./key-store";
import { AIProviderError, generateStructuredDiagram } from "./providers";
import {
  compileStructuredDiagram,
  summarizeElementsForAI,
  type AIStage,
} from "./compiler";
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
  selectedElements: readonly ExcalidrawElement[];
  onClose: () => void;
  onApplyElements: (elements: ExcalidrawElement[], mode?: "append" | "replace_selected") => void;
  onRemoveElementsById: (ids: string[]) => void;
}

export function AIStudioPanel({
  open,
  initialMode,
  selectedElements,
  onClose,
  onApplyElements,
  onRemoveElementsById,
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
  const [prompt, setPrompt] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [stage, setStage] = useState<AIStage>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [lastGeneratedIds, setLastGeneratedIds] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  if (!open) return null;

  const currentKey = keys[activeProvider];
  const currentModel = models[activeProvider];
  const providerPreset = AI_PROVIDERS[activeProvider];
  const isBusy =
    stage !== "idle" && stage !== "done" && stage !== "error" && stage !== "cancelled";

  const sleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(t);
          reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true },
      );
    });

  const handleGenerate = async () => {
    if (!prompt.trim() && mode !== "explain") return;
    if (activeProvider !== "custom" && !currentKey.trim()) {
      setSettingsOpen(true);
      setErrorMsg(`Add your ${providerPreset.label} API key to continue.`);
      setStage("error");
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setErrorMsg(null);
    setExplanation(null);
    setStage("understanding");

    try {
      const contextSummary =
        selectedElements.length > 0 ? summarizeElementsForAI(selectedElements) : undefined;

      setStage("structuring");
      const structured = await generateStructuredDiagram({
        provider: activeProvider,
        apiKey: currentKey,
        model: currentModel,
        customBaseUrl,
        mode,
        prompt: prompt.trim() || "Explain these selected elements.",
        contextSummary,
        signal: controller.signal,
      });

      if (mode === "explain" || structured.explanation) {
        setExplanation(structured.explanation ?? "No explanation returned.");
        setStage("done");
        return;
      }

      setStage("layout");
      const compiled = compileStructuredDiagram(structured, mode);
      const replaceMode = mode === "edit" || mode === "restyle" ? "replace_selected" : "append";

      // Stage 4: Nodes
      if (compiled.nodeElements.length > 0) {
        setStage("nodes");
        onApplyElements(compiled.nodeElements, replaceMode);
        await sleep(160, controller.signal);
      }

      // Stage 5: Connectors
      if (compiled.connectorElements.length > 0) {
        setStage("connectors");
        onApplyElements(compiled.connectorElements, "append");
        await sleep(140, controller.signal);
      }

      // Stage 6: Labels
      if (compiled.labelElements.length > 0) {
        setStage("labels");
        onApplyElements(compiled.labelElements, "append");
        await sleep(120, controller.signal);
      }

      setStage("finalizing");
      setLastGeneratedIds(compiled.allElements.map((e) => e.id));
      setStage("done");
    } catch (err) {
      if (err instanceof AIProviderError && err.code === "ABORTED") {
        setStage("cancelled");
        return;
      }
      if (err instanceof DOMException && err.name === "AbortError") {
        setStage("cancelled");
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : "AI generation failed.");
      setStage("error");
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setStage("cancelled");
  };

  const handleUndoGenerated = () => {
    if (lastGeneratedIds.length === 0) return;
    onRemoveElementsById(lastGeneratedIds);
    setLastGeneratedIds([]);
    setStage("idle");
  };

  return (
    <section
      aria-label="AI Studio"
      data-testid="ai-studio-panel"
      className="pointer-events-auto absolute top-3 left-16 z-20 flex w-[340px] max-w-[calc(100vw-5rem)] flex-col overflow-hidden rounded-2xl border border-hairline bg-surface/98 shadow-float backdrop-blur-xs animate-in fade-in-0 slide-in-from-left-2"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-hairline px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <span className="grid size-6 place-items-center rounded-lg bg-brand-soft text-brand-ink">
            <Sparkles className="size-3.5" />
          </span>
          <div>
            <div className="text-[13px] font-semibold leading-tight">AI Studio</div>
            <div className="text-[10.5px] text-muted-foreground">
              {providerPreset.label} · {currentModel}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant={settingsOpen ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label="BYOK settings"
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <KeyRound className={cn("size-3.5", currentKey ? "text-success" : "text-warning")} />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Close AI Studio" onClick={onClose}>
            <X className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* BYOK Settings Drawer */}
      {settingsOpen && (
        <div className="space-y-2.5 border-b border-hairline bg-sunken/60 px-3.5 py-3 text-[12px]">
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

      {/* Mode Pills */}
      <div className="space-y-2 px-3.5 pt-3">
        <div className="flex flex-wrap gap-1">
          {CREATE_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                mode === m.id
                  ? "bg-primary text-primary-foreground"
                  : "bg-sunken text-muted-foreground hover:text-foreground",
              )}
            >
              {m.label}
            </button>
          ))}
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

      {/* Prompt Input */}
      <div className="space-y-2.5 p-3.5">
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void handleGenerate();
            }
          }}
          rows={3}
          placeholder={
            mode === "mindmap"
              ? "Describe a central topic and branches…"
              : mode === "flowchart"
                ? "Describe steps, decisions, and outcomes…"
                : mode === "explain"
                  ? "Optional question about the selected diagram…"
                  : "Describe the diagram you want to create…"
          }
          className="resize-none text-[12.5px]"
        />

        {/* Real stage-driven progress */}
        {isBusy && (
          <div className="flex items-center justify-between rounded-lg border border-hairline bg-sunken/70 px-2.5 py-2 text-[12px]">
            <span className="flex items-center gap-2 text-foreground">
              <Loader2 className="size-3.5 animate-spin text-brand" />
              {STAGE_LABELS[stage]}
            </span>
            <button
              type="button"
              onClick={handleCancel}
              className="text-[11px] font-medium text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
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

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {lastGeneratedIds.length > 0 && !isBusy && (
              <>
                <Button type="button" variant="ghost" size="xs" onClick={handleUndoGenerated}>
                  <Undo2 className="size-3" /> Undo
                </Button>
                <Button type="button" variant="ghost" size="xs" onClick={() => void handleGenerate()}>
                  <RefreshCw className="size-3" /> Regenerate
                </Button>
              </>
            )}
            {stage === "done" && lastGeneratedIds.length === 0 && !explanation && (
              <span className="inline-flex items-center gap-1 text-[11px] text-success">
                <Check className="size-3" /> Done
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
            <Sparkles className="size-3.5" />
            {isBusy ? "Generating…" : "Generate"}
          </Button>
        </div>
      </div>
    </section>
  );
}
