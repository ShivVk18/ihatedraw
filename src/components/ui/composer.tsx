"use client";

import * as React from "react";
import { ArrowUp, ChevronDown, Loader2, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export interface ComposerMention {
  id: string;
  label: string;
}

export interface ComposerModelOption {
  value: string;
  label: string;
}

/** Turns a model id such as "gemini-3-flash-preview" into "Gemini 3 Flash". */
export function prettyModelName(id: string): string {
  return id
    .split(/[-_]/)
    .filter((part) => part && part !== "preview" && part !== "latest")
    .map((part) => (/^\d/.test(part) ? part : part[0]!.toUpperCase() + part.slice(1)))
    .join(" ");
}

export interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  placeholder?: string;
  /** Canvas items referenced by the prompt, shown inline as chips. */
  mentions?: readonly ComposerMention[];
  onRemoveMention?: (id: string) => void;
  models?: readonly ComposerModelOption[];
  model?: string;
  onModelChange?: (model: string) => void;
  /** Text button instead of the square send icon (e.g. "Generate board + spec"). */
  submitLabel?: string;
  busy?: boolean;
  /** Extra controls placed before the model picker (e.g. voice input). */
  extra?: React.ReactNode;
  size?: "md" | "lg";
  className?: string;
  inputLabel?: string;
}

/**
 * The dark agent composer: lime "/" prefix, inline mention chips, a quiet
 * model picker and a blue send button. Enter submits; Shift+Enter breaks a line.
 */
export const Composer = React.forwardRef<HTMLTextAreaElement, ComposerProps>(function Composer(
  {
    value,
    onChange,
    onSubmit,
    placeholder = "Tell the agent what to change…",
    mentions = [],
    onRemoveMention,
    models,
    model,
    onModelChange,
    submitLabel,
    busy = false,
    extra,
    size = "md",
    className,
    inputLabel = "Message the agent",
  },
  ref,
) {
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    onSubmit(value);
  };
  const lg = size === "lg";

  return (
    <form
      onSubmit={submit}
      className={cn(
        "flex w-full flex-col gap-2 rounded-[20px] bg-ink text-panel shadow-composer ring-1 ring-white/5 dark:bg-mention",
        lg ? "px-5 pt-4 pb-3.5" : "px-3.5 py-2.5",
        className,
      )}
    >
      <div className={cn("flex min-w-0 items-start gap-2.5", !lg && "items-center")}>
        <span aria-hidden className={cn("shrink-0 font-mono font-medium text-agent", lg ? "pt-[3px] text-[15px]" : "text-[14px]")}>
          /
        </span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {mentions.map((m) => (
            <span
              key={m.id}
              className="inline-flex h-6 max-w-[180px] items-center gap-1 rounded-lg bg-mention pr-1 pl-2 font-mono text-[11.5px] text-mention-ink"
            >
              <span className="truncate">@{m.label}</span>
              {onRemoveMention && (
                <button
                  type="button"
                  aria-label={`Remove ${m.label}`}
                  onClick={() => onRemoveMention(m.id)}
                  className="grid size-4 place-items-center rounded text-mention-ink/70 hover:text-mention-ink"
                >
                  <X className="size-3" strokeWidth={2} />
                </button>
              )}
            </span>
          ))}
          <textarea
            ref={ref}
            rows={lg ? 2 : 1}
            value={value}
            aria-label={inputLabel}
            placeholder={busy ? "Agent is working…" : placeholder}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            className={cn(
              "min-w-[140px] flex-1 resize-none bg-transparent text-panel outline-none placeholder:text-on-ink-3 focus-visible:outline-none",
              lg ? "min-h-[52px] text-[16px] leading-[1.5]" : "max-h-24 py-1 text-[14px] leading-5 [field-sizing:content]",
            )}
          />
        </div>
        {!lg && (
          <ComposerActions
            busy={busy}
            extra={extra}
            models={models}
            model={model}
            onModelChange={onModelChange}
            submitLabel={submitLabel}
            canSubmit={value.trim().length > 0}
          />
        )}
      </div>
      {lg && (
        <div className="flex items-center justify-end gap-2">
          <ComposerActions
            busy={busy}
            extra={extra}
            models={models}
            model={model}
            onModelChange={onModelChange}
            submitLabel={submitLabel}
            canSubmit={value.trim().length > 0}
          />
        </div>
      )}
    </form>
  );
});

function ComposerActions({
  busy,
  extra,
  models,
  model,
  onModelChange,
  submitLabel,
  canSubmit,
}: {
  busy: boolean;
  extra?: React.ReactNode;
  models?: readonly ComposerModelOption[];
  model?: string;
  onModelChange?: (model: string) => void;
  submitLabel?: string;
  canSubmit: boolean;
}) {
  const current = models?.find((m) => m.value === model);
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {extra}
      {models && models.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Choose model"
              className="inline-flex h-8 items-center gap-1 rounded-[10px] px-2 font-mono text-[11.5px] text-on-ink-3 transition-colors duration-150 hover:bg-white/10 hover:text-panel"
            >
              <span className="max-w-[120px] truncate">{current?.label ?? "Model"}</span>
              <ChevronDown className="size-3.5" strokeWidth={2} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="font-mono text-[11px] font-medium text-muted-foreground">Model</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={model} onValueChange={(v) => onModelChange?.(v)}>
              {models.map((m) => (
                <DropdownMenuRadioItem key={m.value} value={m.value} className="font-mono text-[12px]">
                  {m.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {submitLabel ? (
        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-9 items-center gap-1.5 rounded-[12px] bg-brand px-3.5 text-[13.5px] font-semibold text-white transition-colors duration-150 ease-out hover:bg-brand-ink disabled:opacity-60"
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {submitLabel}
        </button>
      ) : (
        <button
          type="submit"
          aria-label="Send to agent"
          disabled={busy}
          className={cn(
            "grid size-8 place-items-center rounded-[10px] bg-brand text-white transition-[background-color,opacity] duration-150 ease-out hover:bg-brand-ink disabled:opacity-60",
            !canSubmit && "opacity-80",
          )}
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" strokeWidth={2} />}
        </button>
      )}
    </div>
  );
}
