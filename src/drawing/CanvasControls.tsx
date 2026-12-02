"use client";

import { useState } from "react";
import { Grid3X3, LocateFixed, Map as MapIcon, Minus, Plus } from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { GridStyle } from "./ExcalidrawCanvas";
import { cn } from "@/lib/utils";

export interface CanvasControlsProps {
  zoom: number;
  elements: readonly ExcalidrawElement[];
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
  gridStyle,
  onCycleGrid,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitToContent,
}: CanvasControlsProps) {
  const [minimapOpen, setMinimapOpen] = useState(true);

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
    <>
      {/* Bottom-left compact zoom & grid pill */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-10 flex items-center gap-0.5 rounded-lg border border-hairline bg-surface px-1 py-0.5 shadow-card select-none">
        <button
          type="button"
          aria-label="Toggle minimap"
          aria-pressed={minimapOpen}
          onClick={() => setMinimapOpen((v) => !v)}
          className={cn(
            "grid size-7 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-sunken hover:text-foreground",
            minimapOpen && "bg-brand-soft text-brand-ink",
          )}
          title="Toggle minimap"
        >
          <MapIcon className="size-3.5" />
        </button>

        <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />

        <button
          type="button"
          aria-label="Zoom out"
          onClick={onZoomOut}
          className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-sunken hover:text-foreground"
        >
          <Minus className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Reset zoom"
          onClick={onZoomReset}
          className="type-meta h-7 min-w-[44px] rounded-md px-1 text-center text-foreground hover:bg-sunken"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          onClick={onZoomIn}
          className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-sunken hover:text-foreground"
        >
          <Plus className="size-3.5" />
        </button>

        <span aria-hidden className="mx-0.5 h-4 w-px bg-hairline" />

        <button
          type="button"
          aria-label="Fit to content"
          onClick={onFitToContent}
          className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-sunken hover:text-foreground"
          title="Fit to content"
        >
          <LocateFixed className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Cycle grid"
          onClick={onCycleGrid}
          className="type-meta flex h-7 items-center gap-1 rounded-md px-1.5 text-muted-foreground hover:bg-sunken hover:text-foreground"
          title={`Grid: ${gridStyle}`}
        >
          <Grid3X3 className="size-3" />
          <span className="hidden capitalize sm:inline">{gridStyle}</span>
        </button>
      </div>

      {/* Bottom-right floating minimap preview */}
      {minimapOpen && visibleElements.length > 0 && (
        <div
          aria-label="Canvas minimap"
          className="pointer-events-auto absolute right-3 bottom-3 z-10 hidden overflow-hidden rounded-lg border border-hairline bg-surface p-1.5 shadow-card sm:block"
        >
          <svg
            viewBox={`${minX} ${minY} ${width} ${height}`}
            className="h-20 w-36 cursor-pointer rounded bg-background"
            onClick={onFitToContent}
          >
            {visibleElements.map((el) => (
              <rect
                key={el.id}
                x={el.x}
                y={el.y}
                width={Math.max(el.width, 12)}
                height={Math.max(el.height, 12)}
                rx={2}
                fill={el.type === "text" ? "var(--brand)" : "var(--foreground)"}
                fillOpacity={el.type === "text" ? 0.28 : 0.14}
                stroke="var(--foreground)"
                strokeOpacity={0.35}
                strokeWidth={Math.max(width / 150, 2)}
              />
            ))}
          </svg>
        </div>
      )}
    </>
  );
}
