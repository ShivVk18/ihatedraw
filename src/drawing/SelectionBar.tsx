"use client";

import { Expand, HelpCircle, Palette, Sparkles, Trash2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type AiContextAction = "edit" | "expand" | "restyle" | "explain";

export interface SelectionBarProps {
  selectedCount: number;
  onAiAction: (action: AiContextAction) => void;
  onDeleteSelected: () => void;
  readOnly?: boolean;
}

export function SelectionBar({ selectedCount, onAiAction, onDeleteSelected, readOnly = false }: SelectionBarProps) {
  if (selectedCount === 0 || readOnly) return null;

  return (
    <div
      role="toolbar"
      aria-label="Selection actions"
      data-testid="selection-bar"
      className="pointer-events-auto absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-hairline bg-surface/95 px-1.5 py-1 shadow-lift backdrop-blur-xs animate-in fade-in-0 slide-in-from-top-1"
    >
      <span className="px-2 text-[11.5px] font-medium text-muted-foreground">
        {selectedCount} {selectedCount === 1 ? "object" : "objects"}
      </span>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => onAiAction("edit")}
            className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-brand-ink hover:bg-brand-soft"
          >
            <Sparkles className="size-3.5" />
            <span>AI Edit</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>Edit selected objects with AI</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => onAiAction("expand")}
            className="flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] text-foreground/85 hover:bg-accent"
          >
            <Expand className="size-3.5" />
            <span className="hidden sm:inline">Expand</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>Expand diagram from selection</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => onAiAction("restyle")}
            className="flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] text-foreground/85 hover:bg-accent"
          >
            <Palette className="size-3.5" />
            <span className="hidden sm:inline">Restyle</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>Restyle selected elements with AI</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => onAiAction("explain")}
            className="flex h-7 items-center gap-1 rounded-lg px-2 text-[12px] text-foreground/85 hover:bg-accent"
          >
            <HelpCircle className="size-3.5" />
            <span className="hidden sm:inline">Explain</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>Explain selected diagram</TooltipContent>
      </Tooltip>

      <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Delete selected"
            onClick={onDeleteSelected}
            className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Delete selected</TooltipContent>
      </Tooltip>
    </div>
  );
}
