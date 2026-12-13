"use client";

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  FileText,
  Lock,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from "lucide-react";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@sketchdoc/ui/components/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@sketchdoc/ui/components/tooltip";

export type AiContextAction = "edit" | "expand" | "restyle" | "explain";

export interface SelectionBarProps {
  selectedElements: readonly CanvasElement[];
  /** Shown for a single element while the doc panel is hidden. */
  onOpenDoc?: () => void;
  onEditProperties: () => void;
  onDuplicateSelected: () => void;
  onReorderSelected: (direction: "forward" | "backward") => void;
  onToggleLockSelected: () => void;
  onAiAction?: (action: AiContextAction, presetPrompt?: string) => void;
  onDeleteSelected: () => void;
  readOnly?: boolean;
}

export function SelectionBar({
  selectedElements,
  onOpenDoc,
  onEditProperties,
  onDuplicateSelected,
  onReorderSelected,
  onToggleLockSelected,
  onDeleteSelected,
  readOnly = false,
}: SelectionBarProps) {
  if (selectedElements.length === 0 || readOnly) return null;

  const isLocked = selectedElements.every((el) => el.locked);

  return (
    <div
      role="toolbar"
      aria-label="Selection actions"
      data-testid="selection-bar"
      className="pointer-events-auto absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-[14px] border border-border bg-panel px-1.5 py-1 shadow-lift"
    >
      <span className="px-2 font-mono text-[11px] tabular-nums text-muted-foreground">
        {selectedElements.length}
      </span>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />

      {onOpenDoc && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={onOpenDoc}
              className="flex h-7 items-center gap-1 rounded px-2 text-[12px] text-foreground/85 hover:bg-muted"
            >
              <FileText className="size-3.5" />
              <span>Why?</span>
            </button>
          </TooltipTrigger>
          <TooltipContent>Why it’s here</TooltipContent>
        </Tooltip>
      )}

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onEditProperties}
            className="flex h-7 items-center gap-1 rounded px-2 text-[12px] text-foreground/85 hover:bg-muted"
          >
            <SlidersHorizontal className="size-3.5" />
            <span>Edit</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>Edit properties</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Duplicate"
            onClick={onDuplicateSelected}
            className="grid size-7 place-items-center rounded text-foreground/85 hover:bg-muted"
          >
            <Copy className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Duplicate</TooltipContent>
      </Tooltip>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-7 items-center gap-1 rounded px-2 text-[12px] text-foreground/85 hover:bg-muted"
          >
            <span>Arrange</span>
            <ChevronDown className="size-3 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-40">
          <DropdownMenuItem onSelect={() => onReorderSelected("forward")}>
            <ArrowUp className="size-3.5" /> Bring forward
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onReorderSelected("backward")}>
            <ArrowDown className="size-3.5" /> Send backward
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={isLocked ? "Unlock" : "Lock"}
            onClick={onToggleLockSelected}
            className="grid size-7 place-items-center rounded text-foreground/85 hover:bg-muted"
          >
            {isLocked ? <Lock className="size-3.5 text-accent-hover" /> : <Unlock className="size-3.5" />}
          </button>
        </TooltipTrigger>
        <TooltipContent>{isLocked ? "Unlock" : "Lock"}</TooltipContent>
      </Tooltip>

      <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Delete selected"
            onClick={onDeleteSelected}
            className="grid size-7 place-items-center rounded text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Delete</TooltipContent>
      </Tooltip>
    </div>
  );
}
