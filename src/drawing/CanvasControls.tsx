"use client";

import { useState } from "react";
import { LocateFixed, Map as MapIcon, Minus, Plus, Redo2, Undo2 } from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface CanvasControlsProps {
  zoom: number;
  elements: readonly ExcalidrawElement[];
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFitToContent: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  readOnly?: boolean;
}

export function CanvasControls({
  zoom,
  elements,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitToContent,
  onUndo,
  onRedo,
  readOnly = false,
}: CanvasControlsProps) {
  const [minimapOpen, setMinimapOpen] = useState(false);

  const visibleElements = elements.filter((el) => !el.isDeleted);
  let minX = 0;
  let minY = 0;
  let maxX = 1000;
  let maxY = 700;

  if (visibleElements.length > 0) {
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
    for (const el of visibleElements) {
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + Math.max(el.width, 1));
      maxY = Math.max(maxY, el.y + Math.max(el.height, 1));
    }
    const pad = 80;
    minX -= pad;
    minY -= pad;
    maxX += pad;
    maxY += pad;
  }

  const width = Math.max(maxX - minX, 200);
  const height = Math.max(maxY - minY, 150);

  return (
    <div className="pointer-events-auto absolute right-3 bottom-3 z-10 flex flex-col items-end gap-2">
      {minimapOpen && (
        <div
          aria-label="Canvas minimap"
          className="overflow-hidden rounded-xl border border-hairline bg-surface/95 p-1.5 shadow-lift backdrop-blur-xs"
        >
          <div className="mb-1 flex items-center justify-between px-1 text-[10.5px] font-medium text-muted-foreground">
            <span>Minimap</span>
            <span>{visibleElements.length} objects</span>
          </div>
          <svg
            viewBox={`${minX} ${minY} ${width} ${height}`}
            className="h-24 w-40 cursor-pointer rounded-md bg-sunken/70"
            onClick={onFitToContent}
          >
            {visibleElements.map((el) => (
              <rect
                key={el.id}
                x={el.x}
                y={el.y}
                width={Math.max(el.width, 12)}
                height={Math.max(el.height, 12)}
                rx={4}
                fill={el.type === "text" ? "var(--brand)" : "var(--foreground)"}
                fillOpacity={el.type === "text" ? 0.35 : 0.16}
                stroke="var(--foreground)"
                strokeOpacity={0.3}
                strokeWidth={Math.max(width / 160, 2)}
              />
            ))}
          </svg>
        </div>
      )}

      <div className="flex items-center gap-0.5 rounded-xl border border-hairline bg-surface/95 p-1 shadow-lift backdrop-blur-xs">
        {!readOnly && onUndo && onRedo && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Undo"
                  onClick={onUndo}
                  className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Undo2 className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Undo ⌘Z</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Redo"
                  onClick={onRedo}
                  className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Redo2 className="size-3.5" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Redo ⌘⇧Z</TooltipContent>
            </Tooltip>
            <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />
          </>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Zoom out"
              onClick={onZoomOut}
              className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Minus className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Zoom out</TooltipContent>
        </Tooltip>

        <button
          type="button"
          aria-label="Reset zoom"
          onClick={onZoomReset}
          className="h-7 min-w-[46px] rounded-lg px-1.5 text-center text-[11.5px] font-medium tabular-nums text-foreground hover:bg-accent"
        >
          {Math.round(zoom * 100)}%
        </button>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Zoom in"
              onClick={onZoomIn}
              className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Plus className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Zoom in</TooltipContent>
        </Tooltip>

        <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Fit to content"
              onClick={onFitToContent}
              className="grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <LocateFixed className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Fit to content</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Toggle minimap"
              aria-pressed={minimapOpen}
              onClick={() => setMinimapOpen((v) => !v)}
              className={cn(
                "grid size-7 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground",
                minimapOpen && "bg-brand-soft text-brand-ink",
              )}
            >
              <MapIcon className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>Minimap</TooltipContent>
        </Tooltip>
      </div>
    </div>
  );
}
