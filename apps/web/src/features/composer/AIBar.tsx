"use client";

/**
 * The board's AI bar ("Two-tier dark"): Row 1 is the prompt, Row 2 the tools.
 * It morphs in place for key entry and while generating; Pip starts here and
 * comes back here. Everything the old AI panel did lives in this bar.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AnimatePresence, motion, useAnimate } from "motion/react";
import {
  ChevronDown,
  CornerDownLeft,
  Download,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Square,
  Undo2,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@sketchdoc/ui/components/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@sketchdoc/ui/components/popover";
import { prettyModelName, type ComposerMention } from "@sketchdoc/ui/components/composer";
import { useLabels } from "@sketchdoc/ui/labels";
import { cn } from "@sketchdoc/ui/lib/utils";
import { checkGeminiKey, DiagramGenerationError } from "@sketchdoc/ai/diagram";
import type { ConstructionSpeed, ConstructionStyle } from "@sketchdoc/ai/config";
import type { AIGenerationMode } from "@sketchdoc/ai/schema";
import { Pip } from "@sketchdoc/canvas-kit/mascot/Pip";
import { GEMINI_MODELS, MAX_ATTACHMENT_BYTES, isPlausibleKey, maskKey, sanitizeKey, useComposer } from "./store";
import {
  isWhisperCachedHint,
  isWhisperLoaded,
  loadWhisperModel,
  transcribeWithWhisper,
  type WhisperLanguageMode,
} from "./whisper";
import { announcement, usePipMode, type PipMode } from "./pip-mode";
import { OUTPUT_ORDER, OUTPUTS } from "./outputs";

const GET_KEY_URL = "https://aistudio.google.com/apikey";
const MORPH = { duration: 0.22, ease: "easeOut" } as const;
const LIME = "var(--agent)";

/** Labels for modes started from the command palette or the selection bar. */
const MODE_LABELS: Partial<Record<AIGenerationMode, string>> = {
  flowchart: "Flowchart",
  mindmap: "Mind map",
  illustration: "Illustration",
  edit: "Edit",
  expand: "Expand",
  restyle: "Restyle",
  explain: "Explain",
};

export type AIBarState = "empty" | "typing" | "key" | "generating";

export interface AIBarProps {
  mentions?: readonly ComposerMention[];
  onRemoveMention?: (id: string) => void;
  /** Enter on an empty bar opens the command palette (flowchart, illustration…). */
  onOpenPalette: () => void;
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

const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const divider = "my-2.5 -mr-[14px] -ml-[18px] h-px max-sm:-mr-3 max-sm:-ml-3.5 bg-[#262930]";

export function AIBar({ mentions = [], onRemoveMention, onOpenPalette, className }: AIBarProps) {
  const labels = useLabels();
  const pipMode = usePipMode();
  const s = useComposer();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const keyInputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    void useComposer.getState().loadPrefs();
  }, []);

  // ⌘K, the dock's wand and "Edit prompt" ask for focus through the store.
  useEffect(() => {
    if (s.focusNonce === 0) return;
    (s.keyMode ? keyInputRef.current : inputRef.current)?.focus();
  }, [s.focusNonce, s.keyMode]);

  // Esc during a run asks once ("Stop drawing?"); a second Esc stops.
  useEffect(() => {
    if (!s.busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      const st = useComposer.getState();
      if (st.confirmStop) st.controls?.cancel();
      else st.setConfirmStop(true);
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [s.busy]);

  const canGenerate = s.prompt.trim().length > 0 || s.mode === "explain";

  const send = useCallback(() => {
    const st = useComposer.getState();
    if (st.busy) return;
    if (!st.prompt.trim() && st.mode !== "explain") {
      onOpenPalette();
      return;
    }
    st.controls?.send();
  }, [onOpenPalette]);

  const state: AIBarState = s.keyMode ? "key" : s.busy ? "generating" : s.prompt ? "typing" : "empty";
  const showActionRow =
    state === "empty" && !settingsOpen && !!s.lastRun && s.lastRun.ids.length > 0 && (s.phase === "idle" || s.phase === "done" || s.phase === "returning");
  const showError = (state === "empty" || state === "typing") && !!s.error && (s.phase === "idle" || s.phase === "returning" || s.phase === "error");
  const agent = labels.t("agent.name");
  const placeholder = agent === "agent" ? "Ask the agent to draw, explain or organise…" : `Ask ${agent} to draw, explain or organise…`;

  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-4 z-10 mx-auto flex w-full max-w-[680px] flex-col items-stretch gap-2 px-4 max-sm:bottom-2 max-sm:px-2",
        className,
      )}
    >
      <p aria-live="polite" className="sr-only" data-testid="ai-bar-live">
        {announcement(s.phase, s.progress, s.error)}
      </p>

      <AnimatePresence>
        {showActionRow && s.lastRun && (
          <motion.div
            key="actions"
            data-testid="ai-action-row"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 gap-y-1 self-center rounded-full bg-[#16181D]/90 px-3 py-1 font-mono text-[11.5px] text-[#9FA3AD] shadow-lift"
          >
            <RowButton onClick={() => s.controls?.replay()} icon={<RotateCcw className="size-3" />} label="Replay" />
            <Dot />
            <RowButton onClick={() => s.controls?.undo()} icon={<Undo2 className="size-3" />} label="Undo" />
            <Dot />
            <RowButton onClick={() => s.editLastPrompt()} icon={<Pencil className="size-3" />} label="Edit prompt" />
            {s.lastRun.stats && (
              <>
                <Dot />
                <span data-testid="ai-timings">
                  {s.lastRun.stats.firstCardMs !== null && <>1st card {secs(s.lastRun.stats.firstCardMs)} · </>}
                  Total {secs(s.lastRun.stats.totalMs)}
                </span>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <Popover open={settingsOpen} onOpenChange={setSettingsOpen}>
        <PopoverAnchor asChild>
          <motion.div
            layout
            transition={MORPH}
            data-ai-bar
            data-testid="ai-bar"
            data-state={state}
            data-mode={s.keyMode ? "key" : "prompt"}
            className={cn(
              "pointer-events-auto relative flex w-full flex-col rounded-[22px] bg-[#16181D] pt-[14px] pr-[14px] pb-[12px] pl-[18px] max-sm:pr-3 max-sm:pl-3.5 text-white outline-2 outline-offset-2 transition-[outline-color] duration-150",
              focused && state !== "generating" ? "outline-[#2F5BFF]" : "outline-transparent",
            )}
            style={{
              borderRadius: 22,
              boxShadow:
                state === "generating"
                  ? "0 0 0 2px rgba(200,244,90,.35), 0 18px 44px rgba(22,24,29,.22), inset 0 1px 0 rgba(255,255,255,.06)"
                  : "0 18px 44px rgba(22,24,29,.22), inset 0 1px 0 rgba(255,255,255,.06)",
            }}
          >
            {s.phase === "waking" && pipMode === "full" && <BorderSweep />}

            <AnimatePresence mode="popLayout" initial={false}>
              {state === "key" ? (
                <KeyEntry key="key" inputRef={keyInputRef} />
              ) : state === "generating" ? (
                <GeneratingRows key="gen" pipMode={pipMode} />
              ) : (
                <motion.div
                  key="prompt"
                  layout="position"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={MORPH}
                  className="flex flex-col"
                >
                  {/* Row 1: the prompt */}
                  <div className="flex min-w-0 items-start gap-2.5">
                    <PipSlot pipMode={pipMode} />
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                      {s.attachments.map((a) => (
                        <Chip
                          key={a.id}
                          label={a.name}
                          icon={a.mimeType.startsWith("image/") ? <ImageIcon className="size-3" /> : <FileText className="size-3" />}
                          onRemove={() => s.removeAttachment(a.id)}
                        />
                      ))}
                      {mentions.map((m) => (
                        <Chip key={m.id} label={`@${m.label}`} onRemove={onRemoveMention ? () => onRemoveMention(m.id) : undefined} tone="mention" />
                      ))}
                      <textarea
                        ref={inputRef}
                        rows={1}
                        value={s.prompt}
                        aria-label={`Ask ${agent}`}
                        data-testid="ai-bar-input"
                        placeholder={placeholder}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                        onChange={(e) => s.setPrompt(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            send();
                          }
                        }}
                        className={cn(
                          "min-h-6 min-w-[140px] flex-1 resize-none bg-transparent py-0 font-sans text-[17px] leading-6 text-white caret-[#C8F45A] outline-none placeholder:text-[#9FA3AD]",
                          // Grows to 4 lines, then scrolls; an empty input keeps its placeholder on one line.
                          s.prompt ? "max-h-24 overflow-y-auto [field-sizing:content]" : "h-6 overflow-hidden text-ellipsis whitespace-nowrap",
                        )}
                      />
                    </div>
                  </div>

                  <AnimatePresence initial={false}>
                    {showError && (
                      <motion.div
                        key="error"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.16 }}
                        className="flex flex-wrap items-center gap-2 overflow-hidden pt-1.5 pl-10 font-mono text-[11px] text-[#8A8E98]"
                      >
                        <span role="alert" data-testid="ai-bar-error" className="text-[#FF8F8F]">
                          {s.error}
                        </span>
                        <button type="button" onClick={send} className="underline-offset-2 hover:text-white hover:underline">
                          Try again
                        </button>
                        {s.keyRejected && (
                          <button type="button" onClick={() => s.openKeyMode()} className="underline-offset-2 hover:text-white hover:underline">
                            Change key
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div aria-hidden className={divider} />

                  {/* Row 2: tools */}
                  <div className="flex h-[38px] min-w-0 items-center gap-1.5 max-sm:gap-1" data-testid="ai-bar-tools">
                    <AttachMenu />
                    <PopoverTrigger asChild>
                      <SettingsChip />
                    </PopoverTrigger>
                    <OutputPicker />
                    <span className="flex-1" />
                    <MicButton
                      onTranscript={(t) => {
                        s.setPrompt(t);
                        send();
                      }}
                    />
                    <button
                      type="button"
                      data-testid="ai-generate"
                      disabled={!canGenerate}
                      onClick={send}
                      className={cn(
                        "inline-flex h-[38px] shrink-0 items-center gap-1.5 rounded-[12px] px-4 text-[14px] max-sm:px-3 font-semibold transition-colors duration-150",
                        canGenerate ? "bg-[#2F5BFF] text-white hover:bg-[#2449E0]" : "cursor-not-allowed bg-[#2A2D35] text-[#6B6F79]",
                      )}
                    >
                      Generate
                      <CornerDownLeft aria-hidden className="size-3.5 opacity-80 max-sm:hidden" strokeWidth={2.25} />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </PopoverAnchor>
        <SettingsPopover onClose={() => setSettingsOpen(false)} />
      </Popover>
    </div>
  );
}

function Dot() {
  return <span aria-hidden className="text-white/25">·</span>;
}

function RowButton({ onClick, icon, label }: { onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1 transition-colors hover:text-white">
      {icon}
      {label}
    </button>
  );
}

function Chip({ label, icon, onRemove, tone = "file" }: { label: string; icon?: React.ReactNode; onRemove?: () => void; tone?: "file" | "mention" }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 max-w-[200px] items-center gap-1 rounded-lg pr-1 pl-2 font-mono text-[11.5px]",
        tone === "mention" ? "bg-mention text-mention-ink" : "bg-[#23262D] text-white/85",
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
      {onRemove && (
        <button type="button" aria-label={`Remove ${label}`} onClick={onRemove} className="grid size-4 place-items-center rounded opacity-70 hover:opacity-100">
          <X className="size-3" strokeWidth={2} />
        </button>
      )}
    </span>
  );
}

/** The total is unknown (0) while the model is still writing. */
function drawingStatus({ done, total }: { done: number; total: number }): string {
  return total > 0 ? `Drawing ${Math.min(done + 1, total)} of ${total} cards` : `Drawing card ${done + 1}`;
}

/** Generating: Pip (or its beacon) + "Drawing 4 of 10 cards · prompt" + Pause / Stop; Row 2 is the progress line. */
function GeneratingRows({ pipMode }: { pipMode: PipMode }) {
  const s = useComposer();
  const status =
    s.phase === "drawing"
      ? drawingStatus(s.progress)
      : s.phase === "paused"
        ? "Paused"
        : "Thinking…";
  const canPause = s.phase === "drawing" || s.phase === "paused";
  const fraction = s.progress.total > 0 ? s.progress.done / s.progress.total : 0;
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={MORPH}
      className="flex flex-col"
    >
      <div className="flex h-[38px] min-w-0 items-center gap-2.5">
        <PipSlot pipMode={pipMode} />
        {s.confirmStop ? (
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[15px]">
            <span className="text-white">Stop drawing?</span>
            <button type="button" onClick={() => s.controls?.cancel()} className="h-8 rounded-[10px] bg-white/10 px-3 text-[13px] font-medium hover:bg-white/20">
              Stop
            </button>
            <button type="button" onClick={() => s.setConfirmStop(false)} className="h-8 px-2 text-[13px] text-[#A3A7B0] hover:text-white">
              Keep drawing
            </button>
          </div>
        ) : (
          <p className="min-w-0 flex-1 truncate text-[15px] leading-6" data-testid="ai-bar-status">
            <span className="text-white">{status}</span>
            {s.runPrompt && <span className="text-[#7C808A]"> · {s.runPrompt}</span>}
          </p>
        )}
        <button
          type="button"
          disabled={!canPause}
          onClick={() => (s.phase === "paused" ? s.controls?.resume() : s.controls?.pause())}
          className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[10px] bg-[#23262D] px-3 text-[13px] text-white transition-colors hover:bg-[#2C3038] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {s.phase === "paused" ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
          <span className="max-sm:sr-only">{s.phase === "paused" ? "Resume" : "Pause"}</span>
        </button>
        <button
          type="button"
          onClick={() => s.controls?.cancel()}
          className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-[10px] bg-[#23262D] px-3 text-[13px] text-white transition-colors hover:bg-[#3A2A2D]"
        >
          <Square className="size-3 fill-current" />
          <span className="max-sm:sr-only">Stop</span>
        </button>
      </div>
      <div aria-hidden className={divider} />
      <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-[#23262D]">
        <span
          data-testid="ai-progress-line"
          className={cn("block h-full origin-left rounded-full bg-[#C8F45A] transition-transform duration-300 ease-out", s.progress.total === 0 && "animate-pulse")}
          style={{ transform: `scaleX(${s.progress.total ? Math.max(0.04, fraction) : 0.12})` }}
        />
      </span>
    </motion.div>
  );
}

/**
 * Pip's place in the bar. Idle: the lime "/". On send the "/" morphs into Pip
 * (shared layoutId). In full mode Pip then flies onto the canvas and a lime
 * beacon holds its place; lite and reduced motion keep a still Pip here.
 */
function PipSlot({ pipMode }: { pipMode: PipMode }) {
  const phase = useComposer((s) => s.phase);
  const controls = useComposer((s) => s.controls);
  const active = phase !== "idle";
  const pipAway = pipMode === "full" && active && phase !== "waking";
  const inSlot = active && !pipAway && pipMode !== "off";
  const still = pipMode !== "full";
  const expression =
    phase === "paused" ? "closed" : phase === "done" ? "happy" : phase === "error" ? "cross" : phase === "thinking" ? "look" : "neutral";
  const interactive = phase === "drawing" || phase === "paused";

  return (
    <span data-pip-slot className="relative grid h-6 w-[30px] shrink-0 place-items-center self-center">
      <AnimatePresence mode="popLayout" initial={false}>
        {inSlot ? (
          <motion.button
            key="pip"
            type="button"
            layoutId={still ? undefined : "pip-slot"}
            data-testid="pip-in-bar"
            data-pip-phase={phase}
            aria-label={phase === "paused" ? "Resume drawing" : interactive ? "Pause drawing" : "Pip"}
            title={phase === "paused" ? "Click to continue" : undefined}
            onClick={(e) => {
              if (!interactive) return;
              if (e.shiftKey) controls?.skip();
              else if (phase === "paused") controls?.resume();
              else controls?.pause();
            }}
            className={cn("grid place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-[#C8F45A]", pipMode === "lite" && "transition-opacity duration-200")}
            initial={still ? { opacity: 0 } : { scale: 0.4, scaleY: 0.8 }}
            animate={still ? { opacity: 1 } : { scale: [0.4, 1.08, 1], scaleY: [0.8, 1.15, 1] }}
            exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.6 }}
            transition={still ? { duration: pipMode === "static" ? 0 : 0.2 } : { duration: 0.45, ease: "easeOut" }}
          >
            <Pip size={30} shadow={false} still={still} expression={expression} antennaBlink={still ? 0 : 1} />
          </motion.button>
        ) : pipAway ? (
          <motion.span
            key="beacon"
            aria-hidden
            data-testid="pip-beacon"
            className="size-2 rounded-full"
            style={{ background: LIME }}
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: [1, 1.5, 1], opacity: [1, 0.5, 1] }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
          />
        ) : (
          <motion.span
            key="slash"
            layoutId={pipMode === "full" ? "pip-slot" : undefined}
            aria-hidden
            className="font-mono text-[18px] leading-6 font-medium text-[#C8F45A]"
            initial={{ scale: 0, rotate: 90 }}
            animate={{ scale: 1, rotate: 0 }}
            exit={{ scale: 0, rotate: 90 }}
            transition={{ duration: pipMode === "static" ? 0 : 0.22, ease: "easeOut" }}
          >
            /
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

/** A lime light that runs once around the bar's border (transform-only). */
function BorderSweep() {
  return (
    <motion.span
      aria-hidden
      data-testid="ai-bar-sweep"
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[22px] p-[1.5px]"
      style={{
        WebkitMask: "linear-gradient(black 0 0) content-box, linear-gradient(black 0 0)",
        WebkitMaskComposite: "xor",
        mask: "linear-gradient(black 0 0) content-box exclude, linear-gradient(black 0 0)",
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: [0, 1, 1, 0] }}
      transition={{ duration: 0.6, times: [0, 0.1, 0.8, 1] }}
    >
      <motion.span
        className="absolute top-1/2 left-1/2 -mt-[700px] -ml-[700px] size-[1400px]"
        style={{ background: `conic-gradient(from 0deg, transparent 0 72%, ${LIME} 88%, transparent 100%)` }}
        initial={{ rotate: 0 }}
        animate={{ rotate: 360 }}
        transition={{ duration: 0.6, ease: "linear" }}
      />
    </motion.span>
  );
}

const ghost =
  "inline-flex h-[34px] shrink-0 items-center gap-1 rounded-[10px] px-2 text-[13px] text-[#A3A7B0] transition-colors duration-150 hover:bg-white/[.06] hover:text-white data-[state=open]:bg-white/[.06] data-[state=open]:text-white";

const ATTACH_KINDS = [
  { id: "photo", label: "Photo", accept: "image/*", icon: ImageIcon },
  { id: "pdf", label: "PDF", accept: "application/pdf,.pdf", icon: FileText },
  { id: "file", label: "File", accept: ".txt,.md,.markdown,.csv,.json,text/*", icon: Paperclip },
] as const;

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsDataURL(file);
  });
}

/** "+": attach a photo, PDF or text file. Files go to Gemini inline with the prompt; nothing is uploaded or stored. */
function AttachMenu() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [accept, setAccept] = useState<string>(ATTACH_KINDS[0].accept);
  const add = useComposer((s) => s.addAttachment);

  const onFiles = async (files: FileList | null) => {
    if (!files) return;
    let total = useComposer.getState().attachments.reduce((n, a) => n + a.size, 0);
    for (const file of Array.from(files)) {
      total += file.size;
      if (total > MAX_ATTACHMENT_BYTES) {
        useComposer.setState({ error: "Attachments are limited to 12 MB in total" });
        break;
      }
      const isText = file.type.startsWith("text/") || /\.(md|markdown|txt|csv|json)$/i.test(file.name);
      const mimeType = file.type.startsWith("image/") || file.type === "application/pdf" ? file.type : isText ? "text/plain" : "";
      if (!mimeType) {
        useComposer.setState({ error: `Can't read ${file.name} — attach a photo, PDF or text file` });
        continue;
      }
      add({ name: file.name, mimeType, size: file.size, data: await readAsBase64(file) });
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="Attach" className={cn(ghost, "w-[34px] justify-center px-0")}>
            <Plus className="size-[18px]" strokeWidth={2} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-44">
          {ATTACH_KINDS.map(({ id, label, accept: a, icon: Icon }) => (
            <DropdownMenuItem
              key={id}
              onSelect={() => {
                setAccept(a);
                // Let the accept attribute update before the picker opens.
                requestAnimationFrame(() => inputRef.current?.click());
              }}
            >
              <Icon className="size-4" />
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={accept}
        hidden
        data-testid="ai-attach-input"
        onChange={(e) => {
          void onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** Status dot + model + "· Fast". Opens the settings popover (anchored above the bar). */
function SettingsChip(props: React.ComponentProps<"button">) {
  const model = useComposer((s) => s.model);
  const quality = useComposer((s) => s.quality);
  const apiKey = useComposer((s) => s.apiKey);
  const keyRejected = useComposer((s) => s.keyRejected);
  const keyState = keyRejected ? "error" : apiKey ? "ok" : "none";
  const dot = keyState === "ok" ? "var(--agent)" : keyState === "error" ? "var(--key-error)" : "var(--key-missing)";
  const keyLabel = keyState === "ok" ? "key ready" : keyState === "error" ? "key refused" : "no key";
  return (
    <button
      type="button"
      data-testid="ai-settings-chip"
      data-key-state={keyState}
      aria-label={`Model and key settings: ${prettyModelName(model)}, ${quality}, ${keyLabel}`}
      {...props}
      className="inline-flex h-[34px] min-w-0 shrink items-center gap-1.5 rounded-[10px] max-sm:shrink-0 bg-[#23262D] px-2.5 text-[13px] text-white transition-colors hover:bg-[#2C3038] data-[state=open]:bg-[#2C3038]"
    >
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: dot }} />
      <span className="truncate max-sm:hidden">{prettyModelName(model)}</span>
      <span className="shrink-0 text-[#7C808A]">
        <span className="max-sm:hidden">· </span>
        {quality === "fast" ? "Fast" : "Detailed"}
      </span>
      <ChevronDown aria-hidden className="size-3.5 shrink-0 text-[#7C808A]" strokeWidth={2} />
    </button>
  );
}

const KEY_NOTE = "Held in memory only — cleared when you close the tab. Never saved or sent to our servers.";

function SettingsPopover({ onClose }: { onClose: () => void }) {
  const s = useComposer();
  const sectionLabel = "mb-1.5 font-mono text-[10.5px] tracking-wide text-[#8A8E98] uppercase";
  return (
    <PopoverContent
      side="top"
      align="start"
      sideOffset={10}
      data-testid="ai-settings-popover"
      className="w-[300px] space-y-3.5 bg-[#1C1F25] p-3.5 text-white ring-white/10"
    >
      <section>
        <div className={sectionLabel}>Quality</div>
        <div role="radiogroup" aria-label="Quality" className="grid grid-cols-2 rounded-[10px] bg-[#23262D] p-0.5 text-[13px]">
          {(["fast", "detailed"] as const).map((q) => (
            <button
              key={q}
              type="button"
              role="radio"
              aria-checked={s.quality === q}
              onClick={() => s.setQuality(q)}
              className={cn("h-8 rounded-[8px] capitalize transition-colors", s.quality === q ? "bg-[#3A3E47] text-white" : "text-[#A3A7B0] hover:text-white")}
            >
              {q}
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className={sectionLabel}>Model</div>
        <div role="radiogroup" aria-label="Model" className="space-y-0.5">
          {GEMINI_MODELS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={s.model === m}
              onClick={() => s.setModel(m)}
              className={cn(
                "flex h-8 w-full items-center justify-between rounded-[8px] px-2 text-left text-[13px] transition-colors",
                s.model === m ? "bg-[#23262D] text-white" : "text-[#A3A7B0] hover:bg-white/[.04] hover:text-white",
              )}
            >
              {prettyModelName(m)}
              {s.model === m && <span aria-hidden className="size-1.5 rounded-full bg-[#C8F45A]" />}
            </button>
          ))}
        </div>
      </section>

      <section data-testid="ai-settings-key">
        <div className={sectionLabel}>Gemini key</div>
        <div className="flex items-center gap-2">
          <span className={cn("min-w-0 flex-1 truncate font-mono text-[13px]", s.keyRejected ? "text-[#FF8F8F]" : s.apiKey ? "text-white" : "text-[#8A8E98]")}>
            {s.apiKey ? maskKey(s.apiKey) : "No key yet"}
            {s.keyRejected && " · refused"}
          </span>
          <button
            type="button"
            onClick={() => {
              onClose();
              s.openKeyMode();
            }}
            className="h-7 rounded-[8px] bg-[#23262D] px-2.5 text-[12.5px] hover:bg-[#2C3038]"
          >
            {s.apiKey ? "Change" : "Add key"}
          </button>
          {s.apiKey && (
            <button type="button" onClick={s.clearKey} className="h-7 rounded-[8px] px-2 text-[12.5px] text-[#FF8F8F] hover:bg-white/[.06]">
              Clear
            </button>
          )}
        </div>
        <p className="mt-1.5 font-mono text-[10.5px] leading-snug text-[#8A8E98]">{KEY_NOTE}</p>
      </section>

      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between font-mono text-[10.5px] tracking-wide text-[#8A8E98] uppercase hover:text-white">
          Drawing
          <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-2 space-y-2 text-[12.5px]">
          <Segmented
            label="Speed"
            value={s.prefs.speed}
            options={[
              ["slow", "Slow"],
              ["normal", "Normal"],
              ["fast", "Fast"],
            ]}
            onChange={(v) => s.updatePrefs({ speed: v as ConstructionSpeed })}
          />
          <Segmented
            label="Style"
            value={s.prefs.style}
            options={[
              ["cursor", "Steps"],
              ["progressive", "Fade"],
              ["instant", "Instant"],
            ]}
            onChange={(v) => s.updatePrefs({ style: v as ConstructionStyle })}
          />
          {(
            [
              ["showPip", "Show Pip while generating"],
              ["pauseBetweenSections", "Section pauses"],
              ["connectorAnimation", "Animate arrows"],
              ["textReveal", "Text reveal"],
              ["respectReducedMotion", "Follow reduced motion"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="flex cursor-pointer items-center justify-between gap-2 text-[#D5D7DC]">
              {label}
              <input type="checkbox" checked={s.prefs[k]} onChange={(e) => s.updatePrefs({ [k]: e.target.checked })} className="size-3.5 accent-[#C8F45A]" />
            </label>
          ))}
        </div>
      </details>
    </PopoverContent>
  );
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: ReadonlyArray<readonly [string, string]>; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-[#D5D7DC]">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex rounded-[8px] bg-[#23262D] p-0.5">
        {options.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={value === v}
            onClick={() => onChange(v)}
            className={cn("h-6 rounded-[6px] px-2 text-[12px]", value === v ? "bg-[#3A3E47] text-white" : "text-[#A3A7B0] hover:text-white")}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Diagram ▾": what to make. Palette / selection-bar modes show their own name. */
function OutputPicker() {
  const output = useComposer((s) => s.output);
  const mode = useComposer((s) => s.mode);
  const setOutput = useComposer((s) => s.setOutput);
  const label = mode !== "diagram" ? (MODE_LABELS[mode] ?? mode) : OUTPUTS[output].label;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" data-testid="ai-output-picker" aria-label={`Output: ${label}`} className={ghost}>
          {label}
          <ChevronDown aria-hidden className="size-3.5" strokeWidth={2} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-44">
        <DropdownMenuRadioGroup value={mode === "diagram" ? output : ""} onValueChange={(v) => setOutput(v as typeof output)}>
          {OUTPUT_ORDER.map((o) => (
            <DropdownMenuRadioItem key={o} value={o} className="text-[13px]">
              {OUTPUTS[o].label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** No key: Row 1 → [key][password][Save][✕], Row 2 → "in-memory only · never saved" + "Get a free key ↗". */
function KeyEntry({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [draft, setDraft] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    return () => abortRef.current?.abort();
  }, [inputRef]);

  const fail = (message: string) => {
    setError(message);
    if (scope.current) void animate(scope.current, { x: [0, -6, 6, -4, 4, 0] }, { duration: 0.3 });
  };

  const leave = () => {
    abortRef.current?.abort();
    useComposer.getState().closeKeyMode();
  };

  const save = async () => {
    if (checking) return;
    if (!isPlausibleKey(draft)) {
      fail("That doesn't look like a key — paste it without spaces");
      return;
    }
    const key = sanitizeKey(draft);
    setChecking(true);
    setError(null);
    const abort = new AbortController();
    abortRef.current = abort;
    try {
      await checkGeminiKey(key, { signal: abort.signal });
    } catch (err) {
      if (abort.signal.aborted) return;
      setChecking(false);
      const code = err instanceof DiagramGenerationError ? err.code : null;
      // A rate-limited key is still a working key.
      if (code !== "RATE_LIMITED") {
        if (code !== "NETWORK") useComposer.getState().setKeyRejected(true);
        fail(code === "NETWORK" ? "Couldn't reach Gemini — check your connection and try again" : "That key didn't work — check it and try again");
        return;
      }
    }
    setChecking(false);
    const st = useComposer.getState();
    const pending = st.pendingSend;
    st.setApiKey(key);
    st.closeKeyMode();
    if (pending && st.prompt.trim()) st.controls?.send();
  };

  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={MORPH}
      className="flex flex-col"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          leave();
        }
      }}
    >
      <form
        className="flex h-[38px] min-w-0 items-center gap-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <KeyRound aria-hidden className="size-[18px] shrink-0 text-[#C8F45A]" />
        <div
          ref={scope}
          className={cn(
            "flex h-[38px] min-w-0 flex-1 items-center rounded-[10px] bg-[#1F2228] px-3 ring-1 transition-colors",
            error ? "ring-[#FF6B6B]" : "ring-[#2F5BFF]",
          )}
        >
          <input
            ref={inputRef}
            type="password"
            autoComplete="off"
            spellCheck={false}
            data-testid="ai-key-input"
            aria-label="Gemini API key"
            aria-invalid={error ? true : undefined}
            placeholder="Paste your Gemini API key"
            value={draft}
            disabled={checking}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(null);
            }}
            className="min-w-0 flex-1 bg-transparent font-mono text-[14px] text-white caret-[#C8F45A] outline-none placeholder:font-sans placeholder:text-[#9FA3AD]"
          />
          {checking && <span aria-label="Checking key" className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-[#C8F45A] border-t-transparent" />}
        </div>
        <button
          type="submit"
          disabled={checking}
          className="inline-flex h-[38px] shrink-0 items-center rounded-[12px] bg-[#2F5BFF] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#2449E0] disabled:opacity-60"
        >
          {checking ? "Checking…" : "Save"}
        </button>
        <button type="button" aria-label="Cancel key entry" onClick={leave} className="grid size-[34px] shrink-0 place-items-center rounded-[10px] text-[#A3A7B0] hover:bg-white/[.06] hover:text-white">
          <X className="size-4" />
        </button>
      </form>
      <div aria-hidden className={divider} />
      <div className="flex min-h-5 items-center gap-3 font-mono text-[11px]" data-testid="ai-key-note">
        {error ? (
          <span role="alert" className="min-w-0 truncate text-[#FF8F8F]">
            {error}
          </span>
        ) : (
          <span className="min-w-0 truncate text-[#8A8E98]">in-memory only · never saved</span>
        )}
        <span className="flex-1" />
        <a href={GET_KEY_URL} target="_blank" rel="noreferrer noopener" className="shrink-0 text-[#C8F45A] underline-offset-2 hover:underline">
          Get a free key ↗
        </a>
      </div>
    </motion.div>
  );
}

function MicButton({ onTranscript }: { onTranscript: (text: string) => void }) {
  const [promptOpen, setPromptOpen] = useState(false);
  const [modelReady, setModelReady] = useState(() => isWhisperLoaded());
  const [downloading, setDownloading] = useState(false);
  const [downloadPct, setDownloadPct] = useState(0);
  const [downloadFile, setDownloadFile] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [langMode, setLangMode] = useState<WhisperLanguageMode>("auto");

  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [useFallbackSpeech, setUseFallbackSpeech] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserSpeechSupported = typeof window !== "undefined" && getSpeechRecognitionCtor() !== null;
  const mediaSupported = typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    return () => {
      mediaRecorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      recognitionRef.current?.stop();
    };
  }, []);

  if (!mediaSupported && !browserSpeechSupported) return null;

  const startFallbackSpeech = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = langMode === "hi" ? "hi-IN" : "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) onTranscript(transcript);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const startWhisperRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        if (blob.size < 200) return;
        setTranscribing(true);
        try {
          const text = await transcribeWithWhisper(blob, langMode);
          if (text) {
            onTranscript(text);
          } else {
            toast.info("Didn’t catch any speech — try speaking a little closer.");
          }
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not transcribe audio");
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setListening(true);
    } catch {
      toast.error("Microphone permission denied");
      setListening(false);
    }
  };

  const handleDownloadAndStart = async () => {
    setDownloadError(null);
    setDownloading(true);
    setDownloadPct(0);
    try {
      await loadWhisperModel((p) => {
        setDownloadPct(p.progress);
        if (p.file) setDownloadFile(p.file.split("/").pop() ?? p.file);
      });
      setModelReady(true);
      setDownloading(false);
      setPromptOpen(false);
      await startWhisperRecording();
    } catch (err) {
      setDownloading(false);
      setDownloadError(err instanceof Error ? err.message : "Failed to download Whisper model");
    }
  };

  const handleMicClick = () => {
    if (transcribing || downloading) return;
    if (useFallbackSpeech) {
      startFallbackSpeech();
      return;
    }
    if (listening) {
      mediaRecorderRef.current?.stop();
      setListening(false);
      return;
    }
    if (modelReady || isWhisperLoaded()) {
      setModelReady(true);
      void startWhisperRecording();
      return;
    }
    if (isWhisperCachedHint()) {
      setPromptOpen(true);
      void handleDownloadAndStart();
      return;
    }
    setPromptOpen((v) => !v);
  };

  return (
    <div className="relative">
      {promptOpen && (
        <div
          role="dialog"
          aria-label="Whisper voice model setup"
          className="absolute right-0 bottom-12 z-30 w-72 rounded-2xl border border-white/10 bg-ink p-3.5 text-panel shadow-lift"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[13px] font-semibold text-panel">Hinglish Voice (Whisper Medium)</div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-on-ink-3">
                Download OpenAI Whisper Medium in your browser (~250 MB, cached locally) to speak in Hinglish, Hindi, or English.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close voice setup"
              onClick={() => setPromptOpen(false)}
              className="rounded p-0.5 text-on-ink-3 hover:text-panel"
            >
              <X className="size-3.5" />
            </button>
          </div>

          <div className="mt-2.5 flex items-center gap-1">
            {(
              [
                { id: "auto", label: "Auto (Hinglish)" },
                { id: "hi", label: "Hindi" },
                { id: "en", label: "English" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLangMode(opt.id)}
                className={cn(
                  "flex-1 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors",
                  langMode === opt.id
                    ? "bg-white/15 text-panel"
                    : "text-on-ink-3 hover:bg-white/5 hover:text-panel",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {downloading && (
            <div className="mt-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-on-ink-3">
                <span className="truncate">{downloadFile ?? "Downloading model…"}</span>
                <span className="font-mono">{downloadPct}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-agent transition-all duration-150"
                  style={{ width: `${downloadPct}%` }}
                />
              </div>
            </div>
          )}

          {downloadError && (
            <p className="mt-2 text-[11px] text-danger">{downloadError}</p>
          )}

          <div className="mt-3 flex flex-col gap-1.5">
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadAndStart()}
              className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-[12px] font-semibold text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {downloading ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Downloading…</span>
                </>
              ) : (
                <>
                  <Download className="size-3.5" />
                  <span>Download &amp; Start Mic</span>
                </>
              )}
            </button>
            {browserSpeechSupported && !downloading && (
              <button
                type="button"
                onClick={() => {
                  setUseFallbackSpeech(true);
                  setPromptOpen(false);
                  startFallbackSpeech();
                }}
                className="h-7 w-full rounded-lg text-[11px] text-on-ink-3 hover:bg-white/5 hover:text-panel"
              >
                Use quick browser mic instead
              </button>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={handleMicClick}
        aria-label={
          transcribing
            ? "Transcribing voice"
            : listening
              ? "Stop voice input"
              : "Voice input (Hinglish / Hindi / English)"
        }
        aria-pressed={listening}
        title={
          transcribing
            ? "Transcribing with Whisper…"
            : listening
              ? "Listening… click to stop & generate"
              : "Speak in Hinglish, Hindi or English"
        }
        className={cn(
          ghost,
          "w-[34px] justify-center px-0",
          listening && "text-agent hover:text-agent",
        )}
      >
        {transcribing || downloading ? (
          <Loader2 className="size-[18px] animate-spin" strokeWidth={1.75} />
        ) : listening ? (
          <MicOff className="size-[18px]" strokeWidth={1.75} />
        ) : (
          <Mic className="size-[18px]" strokeWidth={1.75} />
        )}
      </button>
    </div>
  );
}
