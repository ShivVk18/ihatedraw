"use client";

import { useState } from "react";
import { Grid3X3, LocateFixed, Map as MapIcon, Minus, Plus } from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { GridStyle } from "./ExcalidrawCanvas";
import { cn } from "@/lib/utils";

export interface CanvasControlsProps {
  zoom: number;
  elements: readonly ExcalidrawElement[];
  cursorPos: { x: number; y: number } | null;
  gridStyle: GridStyle;
  onCycleGrid: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFitToContent: () => void;
}

export function CanvasControls({
  zoom,
  elements,
  cursorPos,
  gridStyle,
  onCycleGrid,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitToContent,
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
    <div className="relative z-10 shrink-0 select-none">
      {minimapOpen && (
        <div
          aria-label="Canvas minimap"
          className="absolute right-3 bottom-8 border border-hairline bg-surface p-1.5 shadow-card"
        >
          <div className="mb-1 flex items-center justify-between px-1 font-mono text-[10px] text-muted-foreground">
            <span>MINIMAP</span>
            <span>{visibleElements.length}</span>
          </div>
          <svg
            viewBox={`${minX} ${minY} ${width} ${height}`}
            className="h-24 w-44 cursor-pointer bg-background"
            onClick={onFitToContent}
          >
            {visibleElements.map((el) => (
              <rect
                key={el.id}
                x={el.x}
                y={el.y}
                width={Math.max(el.width, 12)}
                height={Math.max(el.height, 12)}
                fill={el.type === "text" ? "var(--brand)" : "var(--foreground)"}
                fillOpacity={el.type === "text" ? 0.3 : 0.14}
                stroke="var(--foreground)"
                strokeOpacity={0.35}
                strokeWidth={Math.max(width / 160, 2)}
              />
            ))}
          </svg>
        </div>
      )}

      <footer
        aria-label="Workbench status bar"
        className="flex h-7 w-full items-center justify-between border-t border-hairline bg-surface px-3 font-mono text-[10.5px] tabular-nums text-muted-foreground"
      >
        <div className="flex items-center gap-3">
          <span className="min-w-[104px]">
            {cursorPos ? `X ${cursorPos.x}  Y ${cursorPos.y}` : "X —  Y —"}
          </span>
          <span aria-hidden className="h-3 w-px bg-hairline" />
          <span>{visibleElements.length} objects</span>
          <span aria-hidden className="h-3 w-px bg-hairline" />
          <button
            type="button"
            onClick={onCycleGrid}
            className="inline-flex items-center gap-1 hover:text-foreground"
            title="Cycle drafting grid"
          >
            <Grid3X3 className="size-3" />
            <span className="capitalize">{gridStyle}</span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={onZoomOut}
            className="grid size-5 place-items-center hover:bg-sunken hover:text-foreground"
          >
            <Minus className="size-3" />
          </button>
          <button
            type="button"
            aria-label="Reset zoom"
            onClick={onZoomReset}
            className="px-1.5 text-foreground hover:bg-sunken"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={onZoomIn}
            className="grid size-5 place-items-center hover:bg-sunken hover:text-foreground"
          >
            <Plus className="size-3" />
          </button>
          <span aria-hidden className="mx-1 h-3 w-px bg-hairline" />
          <button
            type="button"
            aria-label="Fit to content"
            onClick={onFitToContent}
            className="grid size-5 place-items-center hover:bg-sunken hover:text-foreground"
            title="Fit to content"
          >
            <LocateFixed className="size-3" />
          </button>
          <button
            type="button"
            aria-label="Toggle minimap"
            aria-pressed={minimapOpen}
            onClick={() => setMinimapOpen((v) => !v)}
            className={cn(
              "inline-flex h-5 items-center gap-1 px-1.5 hover:bg-sunken hover:text-foreground",
              minimapOpen && "bg-brand-soft text-brand-ink",
            )}
          >
            <MapIcon className="size-3" />
            <span className="hidden sm:inline">Map</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
