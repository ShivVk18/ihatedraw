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
  Wand2,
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
  onAiAction: (action: AiContextAction, presetPrompt?: string) => void;
  onDeleteSelected: () => void;
  readOnly?: boolean;
}

export function SelectionBar({
  selectedElements,
  onEditProperties,
  onDuplicateSelected,
  onReorderSelected,
  onToggleLockSelected,
  onAiAction,
  onDeleteSelected,
  readOnly = false,
}: SelectionBarProps) {
  if (selectedElements.length === 0 || readOnly) return null;

  const isLocked = selectedElements.every((el) => el.locked);
  const allConnectors = selectedElements.every((el) => el.type === "arrow" || el.type === "line");

  const aiOptions: Array<{ action: AiContextAction; label: string; prompt?: string }> = allConnectors
    ? [
        { action: "edit", label: "Improve connector", prompt: "Improve connector clarity and label" },
        { action: "explain", label: "Explain flow", prompt: "Explain the connection flow" },
        { action: "restyle", label: "Restyle connector", prompt: "Restyle connector with clean dashed/solid weight" },
      ]
    : [
        { action: "edit", label: "Improve", prompt: "Improve layout, clarity, and structure" },
        { action: "expand", label: "Expand", prompt: "Expand with supporting nodes and details" },
        { action: "edit", label: "Simplify", prompt: "Simplify into fewer, clearer elements" },
        { action: "explain", label: "Explain" },
        { action: "restyle", label: "Restyle", prompt: "Restyle with cohesive warm studio palette" },
      ];

  return (
    <div
      role="toolbar"
      aria-label="Selection actions"
      data-testid="selection-bar"
      className="pointer-events-auto absolute bottom-16 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-hairline bg-surface px-1.5 py-1 shadow-card"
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

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex h-7 items-center gap-1 rounded px-2 text-[12px] font-medium text-brand-ink hover:bg-brand-soft"
          >
            <Wand2 className="size-3.5" />
            <span>AI Edit</span>
            <ChevronDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-44">
          {aiOptions.map((opt) => (
            <DropdownMenuItem key={opt.label} onSelect={() => onAiAction(opt.action, opt.prompt)}>
              <Wand2 className="size-3.5 text-brand-ink" />
              <span>{opt.label}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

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
