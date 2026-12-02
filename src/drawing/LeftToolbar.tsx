"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Circle,
  Diamond,
  Hand,
  Image as ImageIcon,
  Layers,
  Minus,
  MousePointer2,
  Pencil,
  Square,
  Type,
  Wand2,
} from "lucide-react";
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

type ShapeSubTool = "rectangle" | "ellipse" | "diamond" | "line";

const SHAPE_TOOLS: Array<{
  type: ShapeSubTool;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { type: "rectangle", label: "Rectangle", shortcut: "R", icon: Square },
  { type: "ellipse", label: "Circle", shortcut: "O", icon: Circle },
  { type: "diamond", label: "Diamond", shortcut: "D", icon: Diamond },
  { type: "line", label: "Line", shortcut: "L", icon: Minus },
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

function ToolRowButton({
  label,
  shortcut,
  active,
  accent = false,
  onClick,
  icon: Icon,
  trailing,
  testId,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  accent?: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  trailing?: React.ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "group flex h-8 w-full items-center justify-between rounded-lg px-2 text-[12.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? accent
            ? "bg-brand text-primary-foreground"
            : "bg-brand-soft text-brand-ink"
          : "text-foreground/80 hover:bg-sunken hover:text-foreground",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <Icon className={cn("size-3.5 shrink-0", active ? "" : "text-muted-foreground group-hover:text-foreground")} />
        <span className="truncate">{label}</span>
      </span>
      {trailing ??
        (shortcut ? (
          <span
            className={cn(
              "ml-2 shrink-0 font-mono text-[10px]",
              active ? "opacity-80" : "text-faint group-hover:text-muted-foreground",
            )}
          >
            {shortcut}
          </span>
        ) : null)}
    </button>
  );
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
  const [lastShape, setLastShape] = useState<ShapeSubTool>("rectangle");

  const activeShapeItem =
    SHAPE_TOOLS.find((s) => s.type === activeTool) ??
    SHAPE_TOOLS.find((s) => s.type === lastShape) ??
    SHAPE_TOOLS[0];
  const isShapeActive = SHAPE_TOOLS.some((s) => s.type === activeTool);

  return (
    <nav
      aria-label="Drawing tools"
      data-testid="left-toolbar"
      className="pointer-events-auto absolute top-3 left-3 z-10 flex w-[144px] flex-col gap-1 rounded-xl border border-hairline bg-surface p-1.5 shadow-card"
    >
      {/* Navigation */}
      <div className="space-y-0.5">
        <ToolRowButton
          label="Select"
          shortcut="V"
          icon={MousePointer2}
          active={activeTool === "selection"}
          onClick={() => onSelectTool("selection")}
        />
        <ToolRowButton
          label="Hand"
          shortcut="H"
          icon={Hand}
          active={activeTool === "hand"}
          onClick={() => onSelectTool("hand")}
        />
      </div>

      {!readOnly && (
        <>
          <div aria-hidden className="my-0.5 h-px bg-hairline" />

          {/* Create */}
          <div className="space-y-0.5">
            <ToolRowButton
              label="Draw"
              shortcut="P"
              icon={Pencil}
              active={activeTool === "freedraw"}
              onClick={() => onSelectTool("freedraw")}
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Shape"
                  aria-pressed={isShapeActive}
                  className={cn(
                    "group flex h-8 w-full items-center justify-between rounded-lg px-2 text-[12.5px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isShapeActive
                      ? "bg-brand-soft text-brand-ink"
                      : "text-foreground/80 hover:bg-sunken hover:text-foreground",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <activeShapeItem.icon
                      className={cn(
                        "size-3.5 shrink-0",
                        isShapeActive ? "" : "text-muted-foreground group-hover:text-foreground",
                      )}
                    />
                    <span className="truncate">Shape</span>
                  </span>
                  <span className="ml-1 flex items-center gap-0.5 text-faint">
                    <span className="font-mono text-[10px]">{activeShapeItem.shortcut}</span>
                    <ChevronRight className="size-3" />
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="right" align="start" className="w-40">
                {SHAPE_TOOLS.map((shape) => {
                  const Icon = shape.icon;
                  return (
                    <DropdownMenuItem
                      key={shape.type}
                      onSelect={() => {
                        setLastShape(shape.type);
                        onSelectTool(shape.type);
                      }}
                    >
                      <Icon className="size-4" />
                      <span>{shape.label}</span>
                      <DropdownMenuShortcut>{shape.shortcut}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            <ToolRowButton
              label="Text"
              shortcut="T"
              icon={Type}
              active={activeTool === "text"}
              onClick={() => onSelectTool("text")}
            />
            <ToolRowButton
              label="Connector"
              shortcut="A"
              icon={ArrowUpRight}
              active={activeTool === "arrow"}
              onClick={() => onSelectTool("arrow")}
            />
            <ToolRowButton
              label="Image"
              shortcut="9"
              icon={ImageIcon}
              active={activeTool === "image"}
              onClick={() => onSelectTool("image")}
            />
          </div>

          <div aria-hidden className="my-0.5 h-px bg-hairline" />

          {/* Assist & Structure */}
          <div className="space-y-0.5">
            <ToolRowButton
              label="AI Create"
              shortcut="⌘J"
              icon={Wand2}
              active={aiOpen}
              accent
              testId="ai-create-trigger"
              onClick={onToggleAi}
            />
            <ToolRowButton
              label="Layers"
              icon={Layers}
              active={layersOpen}
              onClick={onToggleLayers}
            />
          </div>
        </>
      )}

      {readOnly && (
        <>
          <div aria-hidden className="my-0.5 h-px bg-hairline" />
          <ToolRowButton
            label="Layers"
            icon={Layers}
            active={layersOpen}
            onClick={onToggleLayers}
          />
        </>
      )}
    </nav>
  );
}
