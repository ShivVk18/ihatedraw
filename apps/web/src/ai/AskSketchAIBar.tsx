"use client";

import { useCallback, useRef, useState } from "react";
import { Check, Mic, MicOff, RotateCcw, X } from "lucide-react";
import { Composer, prettyModelName, type ComposerMention } from "@sketchdoc/ui/components/composer";
import { cn } from "@sketchdoc/ui/lib/utils";
import type { CommandExecutionResult } from "@sketchdoc/ai/commands/executor";
import { AI_PROVIDERS, useBYOKStore } from "./key-store";
import type { CanvasCommand } from "@sketchdoc/ai/commands/schema";
import type { AIGenerationMode } from "@sketchdoc/ai/schema";
import { useLabels } from "@sketchdoc/ui/labels";

export interface AskSketchAIBarProps {
  hasSelection: boolean;
  onOpenPalette: () => void;
  onQuickAction: (mode: AIGenerationMode, prompt?: string) => void;
  onExecutePrompt?: (prompt: string) => Promise<boolean>;
  commandStatus?: CommandExecutionResult | null;
  onConfirmCommand?: (cmd: CanvasCommand) => void;
  onSelectCandidate?: (candidateId: string) => void;
  onUndoCommand?: () => void;
  onDismissStatus?: () => void;
  /** Selected canvas items, shown inline as mention chips. */
  mentions?: readonly ComposerMention[];
  onRemoveMention?: (id: string) => void;
  /** True while the agent is generating. */
  busy?: boolean;
  className?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function AskSketchAIBar({
  onOpenPalette,
  onQuickAction,
  commandStatus,
  onConfirmCommand,
  onSelectCandidate,
  onUndoCommand,
  onDismissStatus,
  mentions,
  onRemoveMention,
  busy = false,
  className,
}: AskSketchAIBarProps) {
  const labels = useLabels();
  const [draft, setDraft] = useState("");
  const activeProvider = useBYOKStore((st) => st.activeProvider);
  const model = useBYOKStore((st) => st.models[st.activeProvider]);
  const setModel = useBYOKStore((st) => st.setModel);
  const models = AI_PROVIDERS[activeProvider].models.map((m) => ({ value: m, label: prettyModelName(m) }));
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const speechSupported = typeof window !== "undefined" && getSpeechRecognitionCtor() !== null;

  const submitPrompt = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) {
        onOpenPalette();
        return;
      }
      setDraft("");
      // Phase 1: route prompts directly to diagram generation (NLP canvas editing deferred to Phase 2)
      onQuickAction("diagram", trimmed);
    },
    [onOpenPalette, onQuickAction],
  );

  const toggleVoice = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setDraft(transcript);
        void submitPrompt(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  return (
    <div
      className={cn(
        "pointer-events-auto absolute bottom-4 left-1/2 z-10 flex w-full max-w-[640px] -translate-x-1/2 flex-col items-center gap-1.5 px-4 max-lg:max-w-none",
        className,
      )}
    >
      {commandStatus && (
        <div
          className="flex w-full flex-col gap-1.5 rounded-[16px] border border-border bg-panel px-3 py-2 text-[12px] shadow-lift"
          role="status"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={
                commandStatus.status === "error" || commandStatus.status === "not_found"
                  ? "text-danger"
                  : "text-foreground"
              }
            >
              {commandStatus.message}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {commandStatus.status === "executed" && commandStatus.canUndo && onUndoCommand && (
                <button
                  type="button"
                  onClick={onUndoCommand}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                >
                  <RotateCcw className="size-3" /> Undo
                </button>
              )}
              {commandStatus.status === "needs_confirmation" &&
                commandStatus.pendingCommand &&
                onConfirmCommand && (
                  <button
                    type="button"
                    onClick={() => onConfirmCommand(commandStatus.pendingCommand!)}
                    className="inline-flex items-center gap-1 rounded-md bg-danger px-2 py-0.5 text-[11px] font-medium text-white hover:opacity-90"
                  >
                    <Check className="size-3" /> Confirm
                  </button>
                )}
              {onDismissStatus && (
                <button
                  type="button"
                  onClick={onDismissStatus}
                  className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                  aria-label="Dismiss"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {commandStatus.status === "ambiguous" &&
            commandStatus.candidates &&
            commandStatus.candidates.length > 0 &&
            onSelectCandidate && (
              <div className="flex flex-wrap gap-1">
                {commandStatus.candidates.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCandidate(c.id)}
                    className="rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                  >
                    {c.label} <span className="text-muted-foreground">({c.type})</span>
                  </button>
                ))}
              </div>
            )}
        </div>
      )}

      <Composer
        placeholder={labels.t("composer.placeholder.board")}
        inputLabel={`Ask ${labels.t("agent.name")}`}
        value={draft}
        onChange={setDraft}
        onSubmit={(v) => void submitPrompt(v)}
        busy={busy}
        mentions={mentions}
        onRemoveMention={onRemoveMention}
        models={models}
        model={model}
        onModelChange={(m) => setModel(activeProvider, m)}
        extra={
          speechSupported ? (
            <button
              type="button"
              onClick={toggleVoice}
              aria-label={listening ? "Stop voice input" : "Voice input"}
              aria-pressed={listening}
              className={cn(
                "grid size-8 place-items-center rounded-[10px] transition-colors duration-150 hover:bg-white/10",
                listening ? "text-agent" : "text-on-ink-3 hover:text-panel",
              )}
            >
              {listening ? <MicOff className="size-4" strokeWidth={1.75} /> : <Mic className="size-4" strokeWidth={1.75} />}
            </button>
          ) : undefined
        }
      />
    </div>
  );
}
