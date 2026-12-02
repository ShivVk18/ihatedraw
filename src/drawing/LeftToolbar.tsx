"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  Circle,
  Diamond,
  Eraser,
  FolderKanban,
  Hand,
  Highlighter,
  Image as ImageIcon,
  Layers,
  Minus,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Spline,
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
  | "marker"
  | "eraser"
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "line"
  | "arrow"
  | "connector"
  | "text"
  | "image";

type GeometrySubTool = "rectangle" | "ellipse" | "diamond" | "line" | "arrow";

const GEOMETRY_TOOLS: Array<{
  type: GeometrySubTool;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { type: "rectangle", label: "Rectangle", shortcut: "R", icon: Square },
  { type: "ellipse", label: "Ellipse", shortcut: "O", icon: Circle },
  { type: "diamond", label: "Diamond", shortcut: "D", icon: Diamond },
  { type: "line", label: "Line", shortcut: "L", icon: Minus },
  { type: "arrow", label: "Arrow", shortcut: "A", icon: ArrowUpRight },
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

function InstrumentButton({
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
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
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
        "relative flex h-8 w-full items-center transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring",
        compact ? "justify-center px-0" : "justify-between px-2.5",
        active
          ? accent
            ? "bg-brand-soft text-brand-ink font-medium"
            : "bg-sunken text-foreground font-medium"
          : "text-muted-foreground hover:bg-sunken/60 hover:text-foreground",
      )}
    >
      {active && <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 bg-brand" />}
      <span className="flex min-w-0 items-center gap-2">
        <Icon
          strokeWidth={1.5}
          className={cn(
            "size-4 shrink-0",
            active && !accent && "text-foreground",
            active && accent && "text-brand-ink",
          )}
        />
        {!compact && <span className="truncate text-[12px]">{label}</span>}
      </span>
      {!compact && shortcut && (
        <span className="ml-1.5 shrink-0 font-mono text-[10px] text-faint">{shortcut}</span>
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
  const [lastGeom, setLastGeom] = useState<GeometrySubTool>("rectangle");

  const activeGeomItem =
    GEOMETRY_TOOLS.find((g) => g.type === activeTool) ??
    GEOMETRY_TOOLS.find((g) => g.type === lastGeom) ??
    GEOMETRY_TOOLS[0];
  const isGeomActive = GEOMETRY_TOOLS.some((g) => g.type === activeTool);

  return (
    <nav
      aria-label="Drawing instruments"
      data-testid="left-toolbar"
      className={cn(
        "z-10 flex h-full shrink-0 flex-col justify-between border-r border-hairline bg-surface select-none transition-[width] duration-150",
        compact ? "w-11" : "w-[152px]",
      )}
    >
      <div className="flex flex-col overflow-y-auto py-1">
        {/* Navigation */}
        <InstrumentButton
          label="Select"
          shortcut="V"
          icon={MousePointer2}
          active={activeTool === "selection"}
          compact={compact}
          onClick={() => onSelectTool("selection")}
        />
        <InstrumentButton
          label="Pan"
          shortcut="H"
          icon={Hand}
          active={activeTool === "hand"}
          compact={compact}
          onClick={() => onSelectTool("hand")}
        />

        {!readOnly && (
          <>
            <div aria-hidden className="mx-2 my-1 h-px bg-hairline" />

            {/* Drawing */}
            <InstrumentButton
              label="Pen"
              shortcut="P"
              icon={Pencil}
              active={activeTool === "freedraw"}
              compact={compact}
              onClick={() => onSelectTool("freedraw")}
            />
            <InstrumentButton
              label="Marker"
              shortcut="M"
              icon={Highlighter}
              active={activeTool === "marker"}
              compact={compact}
              onClick={() => onSelectTool("marker")}
            />
            <InstrumentButton
              label="Eraser"
              shortcut="E"
              icon={Eraser}
              active={activeTool === "eraser"}
              compact={compact}
              onClick={() => onSelectTool("eraser")}
            />

            <div aria-hidden className="mx-2 my-1 h-px bg-hairline" />

            {/* Geometry */}
            <DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="Geometry"
                      aria-pressed={isGeomActive}
                      className={cn(
                        "relative flex h-8 w-full items-center transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring",
                        compact ? "justify-center px-0" : "justify-between px-2.5",
                        isGeomActive
                          ? "bg-sunken font-medium text-foreground"
                          : "text-muted-foreground hover:bg-sunken/60 hover:text-foreground",
                      )}
                    >
                      {isGeomActive && <span aria-hidden className="absolute inset-y-1 left-0 w-0.5 bg-brand" />}
                      <span className="flex min-w-0 items-center gap-2">
                        <activeGeomItem.icon strokeWidth={1.5} className="size-4 shrink-0" />
                        {!compact && <span className="truncate text-[12px]">{activeGeomItem.label}</span>}
                      </span>
                      {!compact && (
                        <span className="ml-1.5 font-mono text-[10px] text-faint">{activeGeomItem.shortcut}</span>
                      )}
                    </button>
                  </DropdownMenuTrigger>
                </TooltipTrigger>
                {compact && (
                  <TooltipContent side="right" className="flex items-center gap-2">
                    <span>Geometry · {activeGeomItem.label}</span>
                    <span className="kbd">{activeGeomItem.shortcut}</span>
                  </TooltipContent>
                )}
              </Tooltip>
              <DropdownMenuContent side="right" align="start" className="w-40">
                {GEOMETRY_TOOLS.map((g) => {
                  const Icon = g.icon;
                  return (
                    <DropdownMenuItem
                      key={g.type}
                      onSelect={() => {
                        setLastGeom(g.type);
                        onSelectTool(g.type);
                      }}
                    >
                      <Icon className="size-4" />
                      <span>{g.label}</span>
                      <DropdownMenuShortcut>{g.shortcut}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuContent>
            </DropdownMenu>

            <div aria-hidden className="mx-2 my-1 h-px bg-hairline" />

            {/* Content */}
            <InstrumentButton
              label="Text"
              shortcut="T"
              icon={Type}
              active={activeTool === "text"}
              compact={compact}
              onClick={() => onSelectTool("text")}
            />
            <InstrumentButton
              label="Image"
              shortcut="9"
              icon={ImageIcon}
              active={activeTool === "image"}
              compact={compact}
              onClick={() => onSelectTool("image")}
            />
            <InstrumentButton
              label="Connector"
              shortcut="C"
              icon={Spline}
              active={activeTool === "connector"}
              compact={compact}
              onClick={() => onSelectTool("connector")}
            />

            <div aria-hidden className="mx-2 my-1 h-px bg-hairline" />

            {/* Intelligence */}
            <InstrumentButton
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

        <div aria-hidden className="mx-2 my-1 h-px bg-hairline" />

        {/* Organization */}
        <InstrumentButton
          label="Layers"
          icon={Layers}
          active={layersOpen}
          compact={compact}
          onClick={onToggleLayers}
        />
        {!readOnly && (
          <InstrumentButton
            label="Assets"
            icon={FolderKanban}
            active={assetsOpen}
            compact={compact}
            onClick={onToggleAssets}
          />
        )}
      </div>

      {/* Compact / Expanded toggle */}
      <div className="border-t border-hairline p-1">
        <button
          type="button"
          aria-label={compact ? "Expand toolbar" : "Compact toolbar"}
          onClick={onToggleCompact}
          className={cn(
            "flex h-7 w-full items-center text-muted-foreground transition-colors hover:bg-sunken/70 hover:text-foreground",
            compact ? "justify-center" : "gap-2 px-2 text-[11px]",
          )}
        >
          {compact ? <PanelLeftOpen className="size-3.5" /> : <PanelLeftClose className="size-3.5" />}
          {!compact && <span>Icon rail</span>}
        </button>
      </div>
    </nav>
  );
}
