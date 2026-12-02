"use client";

import { useState } from "react";
import { GitBranch, Minimize2, Network, Presentation, Wand2 } from "lucide-react";
import type { AIGenerationMode } from "./schema";

export interface AskSketchAIBarProps {
  hasSelection: boolean;
  onOpenPalette: () => void;
  onQuickAction: (mode: AIGenerationMode, prompt?: string) => void;
}

export function AskSketchAIBar({ hasSelection, onOpenPalette, onQuickAction }: AskSketchAIBarProps) {
  const [draft, setDraft] = useState("");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) {
      onOpenPalette();
      return;
    }
    onQuickAction(hasSelection ? "edit" : "diagram", draft.trim());
    setDraft("");
  };

  return (
    <div className="pointer-events-auto absolute bottom-3 left-1/2 z-10 hidden w-full max-w-[460px] -translate-x-1/2 flex-col items-center gap-1.5 px-4 md:flex">
      <form
        onSubmit={submit}
        className="flex h-9 w-full items-center gap-2 rounded-xl border border-hairline bg-surface px-3 shadow-card focus-within:border-brand/60"
      >
        <Wand2 className="size-3.5 shrink-0 text-brand-ink" />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask SketchAI…"
          className="h-full min-w-0 flex-1 bg-transparent text-[12.5px] text-foreground placeholder:text-muted-foreground outline-none"
        />
        <button
          type="button"
          onClick={onOpenPalette}
          className="kbd shrink-0 cursor-pointer hover:text-foreground"
          title="Open command palette"
        >
          ⌘K
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-center gap-1">
        <button
          type="button"
          onClick={() => onQuickAction("diagram")}
          className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground/85 hover:bg-sunken"
        >
          <Network className="size-3 text-muted-foreground" /> Create diagram
        </button>
        {hasSelection && (
          <>
            <button
              type="button"
              onClick={() => onQuickAction("expand", "Expand selection with related nodes")}
              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground/85 hover:bg-sunken"
            >
              <GitBranch className="size-3 text-muted-foreground" /> Expand
            </button>
            <button
              type="button"
              onClick={() => onQuickAction("edit", "Simplify selected diagram")}
              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground/85 hover:bg-sunken"
            >
              <Minimize2 className="size-3 text-muted-foreground" /> Simplify
            </button>
            <button
              type="button"
              onClick={() => onQuickAction("explain", "Explain selected elements")}
              className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground/85 hover:bg-sunken"
            >
              Explain
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => onQuickAction("diagram", "Organize canvas concepts into structured presentation slide frames")}
          className="inline-flex items-center gap-1 rounded-md border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-foreground/85 hover:bg-sunken"
        >
          <Presentation className="size-3 text-muted-foreground" /> Turn into slides
        </button>
      </div>
    </div>
  );
}
