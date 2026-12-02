"use client";

import { useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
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
  readOnly?: boolean;
}

function RailIconButton({
  label,
  shortcut,
  active,
  onClick,
  icon: Icon,
  testId,
}: {
  label: string;
  shortcut?: string;
  active: boolean;
  onClick: () => void;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  testId?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={active}
          data-testid={testId}
          onClick={onClick}
          className={cn(
            "grid size-8 place-items-center rounded-lg transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring",
            active
              ? "bg-brand-soft text-brand-ink"
              : "text-muted-foreground hover:bg-sunken/70 hover:text-foreground",
          )}
        >
          <Icon strokeWidth={1.5} className="size-4" />
        </button>
      </TooltipTrigger>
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
      className="pointer-events-auto absolute top-3 left-3 z-10 flex w-11 flex-col items-center gap-0.5 rounded-xl border border-hairline bg-surface py-1.5 shadow-card select-none"
    >
      {/* Navigation */}
      <RailIconButton
        label="Select"
        shortcut="V"
        icon={MousePointer2}
        active={activeTool === "selection"}
        onClick={() => onSelectTool("selection")}
      />
      <RailIconButton
        label="Pan"
        shortcut="H"
        icon={Hand}
        active={activeTool === "hand"}
        onClick={() => onSelectTool("hand")}
      />

      {!readOnly && (
        <>
          <div aria-hidden className="my-1 h-px w-6 bg-hairline" />

          {/* Drawing */}
          <RailIconButton
            label="Pen"
            shortcut="P"
            icon={Pencil}
            active={activeTool === "freedraw"}
            onClick={() => onSelectTool("freedraw")}
          />
          <RailIconButton
            label="Marker"
            shortcut="M"
            icon={Highlighter}
            active={activeTool === "marker"}
            onClick={() => onSelectTool("marker")}
          />
          <RailIconButton
            label="Eraser"
            shortcut="E"
            icon={Eraser}
            active={activeTool === "eraser"}
            onClick={() => onSelectTool("eraser")}
          />

          <div aria-hidden className="my-1 h-px w-6 bg-hairline" />

          {/* Geometry */}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Shapes"
                    aria-pressed={isGeomActive}
                    className={cn(
                      "relative grid size-8 place-items-center rounded-lg transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring",
                      isGeomActive
                        ? "bg-brand-soft text-brand-ink"
                        : "text-muted-foreground hover:bg-sunken/70 hover:text-foreground",
                    )}
                  >
                    <activeGeomItem.icon strokeWidth={1.5} className="size-4" />
                    <ChevronRight className="absolute right-0.5 bottom-0.5 size-2.5 opacity-60" />
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="right" className="flex items-center gap-2">
                <span>Shapes · {activeGeomItem.label}</span>
                <span className="kbd">{activeGeomItem.shortcut}</span>
              </TooltipContent>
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

          <RailIconButton
            label="Text"
            shortcut="T"
            icon={Type}
            active={activeTool === "text"}
            onClick={() => onSelectTool("text")}
          />
          <RailIconButton
            label="Image"
            shortcut="9"
            icon={ImageIcon}
            active={activeTool === "image"}
            onClick={() => onSelectTool("image")}
          />
          <RailIconButton
            label="Connector"
            shortcut="C"
            icon={Spline}
            active={activeTool === "connector"}
            onClick={() => onSelectTool("connector")}
          />

          <div aria-hidden className="my-1 h-px w-6 bg-hairline" />

          {/* Intelligence */}
          <RailIconButton
            label="AI Create"
            shortcut="⌘J"
            icon={Wand2}
            active={aiOpen}
            testId="ai-create-trigger"
            onClick={onToggleAi}
          />
        </>
      )}

      <div aria-hidden className="my-1 h-px w-6 bg-hairline" />

      {/* Workspace */}
      <RailIconButton
        label="Layers"
        icon={Layers}
        active={layersOpen}
        onClick={onToggleLayers}
      />
      {!readOnly && (
        <RailIconButton
          label="Assets"
          icon={FolderKanban}
          active={assetsOpen}
          onClick={onToggleAssets}
        />
      )}
    </nav>
  );
}
