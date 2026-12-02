"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Circle,
  Diamond,
  FolderKanban,
  Hand,
  Image as ImageIcon,
  Layers,
  Minus,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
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
  assetsOpen: boolean;
  onToggleAssets: () => void;
  compact: boolean;
  onToggleCompact: () => void;
  readOnly?: boolean;
}

function RailSectionLabel({ label, compact }: { label: string; compact: boolean }) {
  if (compact) return <div aria-hidden className="mx-2 my-1 h-px bg-hairline" />;
  return (
    <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-faint uppercase">
      {label}
    </div>
  );
}

function RailToolButton({
  label,
  shortcut,
  active,
  compact,
  accent = false,
  onClick,
  icon: Icon,
  testId,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  compact: boolean;
  accent?: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string }>;
  testId?: string;
}) {
  const btn = (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "relative flex h-8 w-full items-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        compact ? "justify-center px-0" : "justify-between px-2.5",
        active
          ? accent
            ? "bg-brand-soft text-brand-ink font-medium"
            : "bg-sunken/85 text-foreground font-medium"
          : "text-muted-foreground hover:bg-sunken/50 hover:text-foreground",
      )}
    >
      {active && <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 bg-brand" />}
      <span className="flex min-w-0 items-center gap-2.5">
        <Icon className={cn("size-4 shrink-0", active && !accent && "text-foreground", active && accent && "text-brand-ink")} />
        {!compact && <span className="truncate text-[12.5px]">{label}</span>}
      </span>
      {!compact && shortcut && (
        <span className="ml-2 shrink-0 font-mono text-[10px] text-faint">{shortcut}</span>
      )}
    </button>
  );

  if (!compact) return btn;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{btn}</TooltipTrigger>
      <TooltipContent side="right" className="flex items-center gap-2">
        <span>{label}</span>
        {shortcut && <span className="kbd">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

export function LeftToolbar({
  activeTool,
  onSelectTool,
  aiOpen,
  onToggleAi,
  layersOpen,
  onToggleLayers,
  assetsOpen,
  onToggleAssets,
  compact,
  onToggleCompact,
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
      className={cn(
        "z-10 flex h-full shrink-0 flex-col justify-between border-r border-hairline bg-surface select-none transition-[width] duration-150",
        compact ? "w-12" : "w-[172px]",
      )}
    >
      <div className="flex flex-col overflow-y-auto py-1.5">
        {/* Navigation */}
        {!compact && <RailSectionLabel label="Navigate" compact={compact} />}
        <RailToolButton
          label="Select"
          shortcut="V"
          icon={MousePointer2}
          active={activeTool === "selection"}
          compact={compact}
          onClick={() => onSelectTool("selection")}
        />
        <RailToolButton
          label="Hand"
          shortcut="H"
          icon={Hand}
          active={activeTool === "hand"}
          compact={compact}
          onClick={() => onSelectTool("hand")}
        />

        {!readOnly && (
          <>
            <RailSectionLabel label="Create" compact={compact} />
            <RailToolButton
              label="Draw"
              shortcut="P"
              icon={Pencil}
              active={activeTool === "freedraw"}
              compact={compact}
              onClick={() => onSelectTool("freedraw")}
            />

            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Shapes"
                      aria-pressed={isShapeActive}
                      className={cn(
                        "relative flex h-8 w-full items-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        compact ? "justify-center px-0" : "justify-between px-2.5",
                        isShapeActive
                          ? "bg-sunken/85 font-medium text-foreground"
                          : "text-muted-foreground hover:bg-sunken/50 hover:text-foreground",
                      )}
                    >
                      {isShapeActive && <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 bg-brand" />}
                      <span className="flex min-w-0 items-center gap-2.5">
                        <activeShapeItem.icon className="size-4 shrink-0" />
                        {!compact && <span className="truncate text-[12.5px]">Shapes</span>}
                      </span>
                      {!compact && (
                        <span className="ml-1 flex items-center gap-0.5 text-faint">
                          <span className="font-mono text-[10px]">{activeShapeItem.shortcut}</span>
                          <ChevronRight className="size-3" />
                        </span>
                      )}
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                {compact && (
                  <TooltipContent side="right" className="flex items-center gap-2">
                    <span>Shapes ({activeShapeItem.label})</span>
                    <span className="kbd">{activeShapeItem.shortcut}</span>
                  </TooltipContent>
                )}
              </Tooltip>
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

            <RailToolButton
              label="Connector"
              shortcut="A"
              icon={ArrowUpRight}
              active={activeTool === "arrow"}
              compact={compact}
              onClick={() => onSelectTool("arrow")}
            />
            <RailToolButton
              label="Text"
              shortcut="T"
              icon={Type}
              active={activeTool === "text"}
              compact={compact}
              onClick={() => onSelectTool("text")}
            />
            <RailToolButton
              label="Image"
              shortcut="9"
              icon={ImageIcon}
              active={activeTool === "image"}
              compact={compact}
              onClick={() => onSelectTool("image")}
            />

            <RailSectionLabel label="Intelligence" compact={compact} />
            <RailToolButton
              label="AI Create"
              shortcut="⌘J"
              icon={Wand2}
              active={aiOpen}
              accent
              compact={compact}
              testId="ai-create-trigger"
              onClick={onToggleAi}
            />
          </>
        )}

        <RailSectionLabel label="Organize" compact={compact} />
        <RailToolButton
          label="Layers"
          icon={Layers}
          active={layersOpen}
          compact={compact}
          onClick={onToggleLayers}
        />
        {!readOnly && (
          <RailToolButton
            label="Assets"
            icon={FolderKanban}
            active={assetsOpen}
            compact={compact}
            onClick={onToggleAssets}
          />
        )}
      </div>

      {/* Rail density toggle */}
      <div className="border-t border-hairline p-1">
        <button
          type="button"
          aria-label={compact ? "Expand toolbar" : "Collapse toolbar"}
          onClick={onToggleCompact}
          className={cn(
            "flex h-7 w-full items-center rounded-md text-muted-foreground transition-colors hover:bg-sunken/70 hover:text-foreground",
            compact ? "justify-center" : "gap-2 px-2 text-[11.5px]",
          )}
        >
          {compact ? <PanelLeftOpen className="size-3.5" /> : <PanelLeftClose className="size-3.5" />}
          {!compact && <span>Compact rail</span>}
        </button>
      </div>
    </nav>
  );
}
