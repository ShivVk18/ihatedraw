"use client";

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  Lock,
  SlidersHorizontal,
  Trash2,
  Unlock,
} from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type AiContextAction = "edit" | "expand" | "restyle" | "explain";

export interface SelectionBarProps {
  selectedElements: readonly ExcalidrawElement[];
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
      className="pointer-events-auto absolute top-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-hairline bg-surface px-1.5 py-1 shadow-card"
    >
      <span className="px-2 font-mono text-[11px] tabular-nums text-muted-foreground">
        {selectedElements.length}
      </span>
      <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onEditProperties}
            className="flex h-7 items-center gap-1 rounded px-2 text-[12px] text-foreground/85 hover:bg-sunken"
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
            className="grid size-7 place-items-center rounded text-foreground/85 hover:bg-sunken"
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
            className="flex h-7 items-center gap-1 rounded px-2 text-[12px] text-foreground/85 hover:bg-sunken"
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
            className="grid size-7 place-items-center rounded text-foreground/85 hover:bg-sunken"
          >
            {isLocked ? <Lock className="size-3.5 text-brand-ink" /> : <Unlock className="size-3.5" />}
          </button>
        </TooltipTrigger>
        <TooltipContent>{isLocked ? "Unlock" : "Lock"}</TooltipContent>
      </Tooltip>

      <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />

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
