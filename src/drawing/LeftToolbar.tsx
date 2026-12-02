"use client";

import {
  ArrowUpRight,
  Circle,
  Diamond,
  Eraser,
  Frame,
  Hand,
  Image as ImageIcon,
  Layers,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Pencil,
  Sparkles,
  Square,
  Type,
  Wand2,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type CanvasToolType =
  | "selection"
  | "hand"
  | "freedraw"
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "arrow"
  | "text"
  | "image"
  | "line"
  | "frame"
  | "eraser"
  | "laser";

interface ToolItem {
  type: CanvasToolType;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRIMARY_TOOLS: ToolItem[] = [
  { type: "selection", label: "Select", shortcut: "V", icon: MousePointer2 },
  { type: "hand", label: "Hand / Pan", shortcut: "H", icon: Hand },
  { type: "freedraw", label: "Pen", shortcut: "P", icon: Pencil },
  { type: "rectangle", label: "Rectangle", shortcut: "R", icon: Square },
  { type: "ellipse", label: "Circle", shortcut: "O", icon: Circle },
  { type: "diamond", label: "Diamond", shortcut: "D", icon: Diamond },
  { type: "arrow", label: "Arrow / Connector", shortcut: "A", icon: ArrowUpRight },
  { type: "text", label: "Text", shortcut: "T", icon: Type },
  { type: "image", label: "Image", shortcut: "9", icon: ImageIcon },
];

const EXTRA_TOOLS: ToolItem[] = [
  { type: "line", label: "Line", shortcut: "L", icon: Minus },
  { type: "frame", label: "Frame", shortcut: "F", icon: Frame },
  { type: "eraser", label: "Eraser", shortcut: "E", icon: Eraser },
  { type: "laser", label: "Laser pointer", shortcut: "K", icon: Wand2 },
];

export interface LeftToolbarProps {
  activeTool: string;
  onSelectTool: (tool: CanvasToolType) => void;
  aiOpen: boolean;
  onToggleAi: () => void;
  layersOpen: boolean;
  onToggleLayers: () => void;
  readOnly?: boolean;
}

export function LeftToolbar({
  activeTool,
  onSelectTool,
  aiOpen,
  onToggleAi,
  layersOpen,
  onToggleLayers,
  readOnly = false,
}: LeftToolbarProps) {
  const isExtraActive = EXTRA_TOOLS.some((t) => t.type === activeTool);

  return (
    <nav
      aria-label="Drawing tools"
      data-testid="left-toolbar"
      className="pointer-events-auto absolute top-1/2 left-3 z-10 flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-xl border border-hairline bg-surface/95 p-1 shadow-lift backdrop-blur-xs"
    >
      {PRIMARY_TOOLS.map((tool) => {
        if (readOnly && tool.type !== "selection" && tool.type !== "hand") return null;
        const Icon = tool.icon;
        const active = activeTool === tool.type;
        return (
          <Tooltip key={tool.type}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={tool.label}
                aria-pressed={active}
                onClick={() => onSelectTool(tool.type)}
                className={cn(
                  "grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                  active && "bg-brand-soft text-brand-ink hover:bg-brand-soft hover:text-brand-ink",
                )}
              >
                <Icon className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right" className="flex items-center gap-2">
              <span>{tool.label}</span>
              <span className="kbd">{tool.shortcut}</span>
            </TooltipContent>
          </Tooltip>
        );
      })}

      <div aria-hidden className="my-1 h-px w-5 bg-hairline" />

      {!readOnly && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="AI Create"
              aria-pressed={aiOpen}
              data-testid="ai-create-trigger"
              onClick={onToggleAi}
              className={cn(
                "grid size-8 place-items-center rounded-lg transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                aiOpen
                  ? "bg-brand text-white shadow-xs"
                  : "text-brand-ink hover:bg-brand-soft",
              )}
            >
              <Sparkles className="size-4" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" className="flex items-center gap-2">
            <span>AI Create</span>
            <span className="kbd">⌘J</span>
          </TooltipContent>
        </Tooltip>
      )}

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label="Layers"
            aria-pressed={layersOpen}
            onClick={onToggleLayers}
            className={cn(
              "grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              layersOpen && "bg-accent text-foreground",
            )}
          >
            <Layers className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">Layers &amp; objects</TooltipContent>
      </Tooltip>

      {!readOnly && (
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Additional tools"
                  className={cn(
                    "grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    isExtraActive && "bg-brand-soft text-brand-ink",
                  )}
                >
                  <MoreHorizontal className="size-4" />
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="right">Additional tools</TooltipContent>
          </Tooltip>
          <DropdownMenuContent side="right" align="end" className="w-44">
            {EXTRA_TOOLS.map((tool) => {
              const Icon = tool.icon;
              return (
                <DropdownMenuItem key={tool.type} onSelect={() => onSelectTool(tool.type)}>
                  <Icon className="size-4" />
                  <span>{tool.label}</span>
                  <DropdownMenuShortcut>{tool.shortcut}</DropdownMenuShortcut>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </nav>
  );
}
