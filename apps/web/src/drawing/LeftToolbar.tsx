"use client";

import { useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChevronRight,
  Circle,
  CornerDownRight,
  Diamond,
  Eraser,
  Frame,
  Hand,
  Hexagon,
  Highlighter,
  Minus,
  MousePointer2,
  MoveHorizontal,
  Pencil,
  RectangleHorizontal,
  Spline,
  Square,
  Squircle,
  Star,
  StickyNote,
  Triangle,
  Type,
  Wand2,
  Zap,
} from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@sketchdoc/ui/components/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@sketchdoc/ui/components/dropdown-menu";
import { ToolDock, ToolDockButton, ToolDockSeparator, toolDockButtonClass } from "@sketchdoc/ui/components/tool-dock";
import { useLabels } from "@sketchdoc/ui/labels";

export type CanvasToolType =
  | "selection"
  | "hand"
  | "freedraw"
  | "marker"
  | "eraser"
  | "rectangle"
  | "squircle"
  | "pill"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "hexagon"
  | "star"
  | "sticky"
  | "frame"
  | "line"
  | "arrow"
  | "double-arrow"
  | "connector"
  | "double-connector"
  | "curved-connector"
  | "text"
  | "laser"
  | "image";

type GeometrySubTool =
  | "rectangle"
  | "squircle"
  | "pill"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "hexagon"
  | "star"
  | "sticky"
  | "frame";

type ConnectorSubTool =
  | "connector"
  | "double-connector"
  | "curved-connector"
  | "arrow"
  | "double-arrow"
  | "line";

const CONNECTOR_TOOLS: Array<{
  type: ConnectorSubTool;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { type: "connector", label: "Elbow connector", shortcut: "C", icon: Spline },
  { type: "double-connector", label: "Double connector", shortcut: "X", icon: ArrowLeftRight },
  { type: "curved-connector", label: "Curved connector", shortcut: "Q", icon: CornerDownRight },
  { type: "arrow", label: "Arrow", shortcut: "A", icon: ArrowUpRight },
  { type: "double-arrow", label: "Double arrow", shortcut: "W", icon: MoveHorizontal },
  { type: "line", label: "Line", shortcut: "L", icon: Minus },
];

const GEOMETRY_TOOLS: Array<{
  type: GeometrySubTool;
  label: string;
  shortcut: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { type: "rectangle", label: "Box", shortcut: "R", icon: Square },
  { type: "squircle", label: "Squircle", shortcut: "U", icon: Squircle },
  { type: "pill", label: "Pill", shortcut: "B", icon: RectangleHorizontal },
  { type: "ellipse", label: "Ellipse", shortcut: "O", icon: Circle },
  { type: "diamond", label: "Diamond", shortcut: "D", icon: Diamond },
  { type: "triangle", label: "Triangle", shortcut: "3", icon: Triangle },
  { type: "hexagon", label: "Hexagon", shortcut: "6", icon: Hexagon },
  { type: "star", label: "Star", shortcut: "5", icon: Star },
  { type: "sticky", label: "Note", shortcut: "S", icon: StickyNote },
  { type: "frame", label: "Frame", shortcut: "F", icon: Frame },
];

export interface LeftToolbarProps {
  activeTool: string;
  onSelectTool: (tool: CanvasToolType) => void;
  /** Focuses the AI bar (the wand). */
  onFocusAi: () => void;
  readOnly?: boolean;
}

export function LeftToolbar({
  activeTool,
  onSelectTool,
  onFocusAi,
  readOnly = false,
}: LeftToolbarProps) {
  const [lastGeom, setLastGeom] = useState<GeometrySubTool>("diamond");
  const [lastConn, setLastConn] = useState<ConnectorSubTool>("connector");
  const labels = useLabels();

  const activeConn = CONNECTOR_TOOLS.find((c) => c.type === activeTool);
  const connIcon = activeConn?.icon ?? CONNECTOR_TOOLS.find((c) => c.type === lastConn)?.icon ?? Spline;
  const connLabel = activeConn?.label ?? CONNECTOR_TOOLS.find((c) => c.type === lastConn)?.label ?? "Arrows & Connectors";

  const moreItems = [
    ...GEOMETRY_TOOLS.filter((g) => g.type !== "rectangle" && g.type !== "sticky"),
    { type: "marker" as const, label: "Marker", shortcut: "M", icon: Highlighter },
    { type: "laser" as const, label: "Laser pointer", shortcut: "K", icon: Zap },
  ];
  const activeMore = moreItems.find((g) => g.type === activeTool);
  const moreIcon = activeMore?.icon ?? GEOMETRY_TOOLS.find((g) => g.type === lastGeom)?.icon ?? Diamond;

  return (
    <ToolDock
      aria-label="Tools"
      data-testid="left-toolbar"
      orientation="responsive"
      className="pointer-events-auto absolute top-16 left-3 z-10 max-h-[calc(100%-168px)] lg:top-1/2 lg:max-h-[calc(100%-136px)] lg:-translate-y-1/2 max-sm:top-auto max-sm:right-3 max-sm:bottom-[124px] max-sm:max-h-none"
    >
      <ToolDockButton label="Select" shortcut="V" icon={MousePointer2} active={activeTool === "selection"} onClick={() => onSelectTool("selection")} />
      <ToolDockButton label="Pan" shortcut="H" icon={Hand} active={activeTool === "hand"} onClick={() => onSelectTool("hand")} />

      {!readOnly && (
        <>
          <ToolDockSeparator />
          <ToolDockButton label={labels.t("tool.box")} shortcut="R" icon={Square} active={activeTool === "rectangle"} onClick={() => onSelectTool("rectangle")} />
          <ToolDockButton label={labels.t("tool.note")} shortcut="S" icon={StickyNote} active={activeTool === "sticky"} onClick={() => onSelectTool("sticky")} />

          {/* Arrows & Connectors menu */}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Arrows and connectors"
                    aria-pressed={Boolean(activeConn)}
                    className={toolDockButtonClass(Boolean(activeConn))}
                  >
                    {(() => {
                      const Icon = connIcon;
                      return <Icon strokeWidth={1.75} className="size-[18px]" />;
                    })()}
                    <ChevronRight className="absolute right-1 bottom-1 size-2.5 opacity-60" strokeWidth={2} />
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="right">{connLabel}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent side="right" align="start" className="w-48">
              {CONNECTOR_TOOLS.map((c) => {
                const Icon = c.icon;
                return (
                  <DropdownMenuItem
                    key={c.type}
                    onSelect={() => {
                      setLastConn(c.type);
                      onSelectTool(c.type);
                    }}
                  >
                    <Icon className="size-4" strokeWidth={1.75} />
                    <span>{c.label}</span>
                    <DropdownMenuShortcut>{c.shortcut}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>

          <ToolDockButton label={labels.t("tool.pen")} shortcut="P" icon={Pencil} active={activeTool === "freedraw"} onClick={() => onSelectTool("freedraw")} />
          <ToolDockButton label={labels.t("tool.text")} shortcut="T" icon={Type} active={activeTool === "text"} onClick={() => onSelectTool("text")} />

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="More tools" aria-pressed={Boolean(activeMore)} className={toolDockButtonClass(Boolean(activeMore))}>
                    {(() => {
                      const Icon = moreIcon;
                      return <Icon strokeWidth={1.75} className="size-[18px]" />;
                    })()}
                    <ChevronRight className="absolute right-1 bottom-1 size-2.5 opacity-60" strokeWidth={2} />
                  </button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="right">More tools</TooltipContent>
            </Tooltip>
            <DropdownMenuContent side="right" align="start" className="w-44">
              {moreItems.map((g) => {
                const Icon = g.icon;
                return (
                  <DropdownMenuItem
                    key={g.type}
                    onSelect={() => {
                      if (g.type !== "marker" && g.type !== "laser") setLastGeom(g.type);
                      onSelectTool(g.type);
                    }}
                  >
                    <Icon className="size-4" strokeWidth={1.75} />
                    <span>{g.label}</span>
                    <DropdownMenuShortcut>{g.shortcut}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <ToolDockButton label="Eraser" shortcut="E" icon={Eraser} active={activeTool === "eraser"} onClick={() => onSelectTool("eraser")} />

          <ToolDockSeparator />
          <ToolDockButton label={labels.t("tool.makeDiagram")} shortcut="⌘J" icon={Wand2} active={false} testId="ai-focus-trigger" onClick={onFocusAi} />
        </>
      )}
    </ToolDock>
  );
}
