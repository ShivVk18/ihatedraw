"use client";

import { useCallback, useRef, useState } from "react";
import {
  Check,
  Mic,
  MicOff,
  RotateCcw,
  Wand2,
  X,
} from "lucide-react";
import type { CommandExecutionResult } from "./commands/executor";
import type { CanvasCommand } from "./commands/schema";
import type { AIGenerationMode } from "./schema";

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
}: AskSketchAIBarProps) {
  const [draft, setDraft] = useState("");
  const busy = false;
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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitPrompt(draft);
  };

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
    <div className="pointer-events-auto absolute bottom-3 left-1/2 z-10 hidden w-full max-w-[480px] -translate-x-1/2 flex-col items-center gap-1.5 px-4 md:flex">
      {commandStatus && (
        <div
          className="flex w-full flex-col gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-2 text-[12px] shadow-card"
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
                  className="inline-flex items-center gap-1 rounded-md border border-hairline bg-sunken px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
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
                    className="rounded-md border border-hairline bg-sunken px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                  >
                    {c.label} <span className="text-muted-foreground">({c.type})</span>
                  </button>
                ))}
              </div>
            )}
        </div>
      )}

      <form
        onSubmit={submit}
        className="flex h-9 w-full items-center gap-2 rounded-xl border border-hairline bg-surface px-3 shadow-card focus-within:border-brand/60"
      >
        <Wand2 className="size-3.5 shrink-0 text-brand-ink" />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
          placeholder={busy ? "Generating…" : "Describe a diagram to create with SketchAI…"}
          className="h-full min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground placeholder:text-muted-foreground outline-none"
        />
        {speechSupported && (
          <button
            type="button"
            onClick={toggleVoice}
            className={`rounded p-1 transition-colors ${
              listening ? "text-danger" : "text-muted-foreground hover:text-foreground"
            }`}
            title={listening ? "Stop voice input" : "Voice command"}
          >
            {listening ? <MicOff className="size-3.5" /> : <Mic className="size-3.5" />}
          </button>
        )}
        <button
          type="button"
          onClick={onOpenPalette}
          className="kbd shrink-0 cursor-pointer hover:text-foreground"
          title="Open command palette"
        >
          ⌘K
        </button>
      </form>
    </div>
  );
}
