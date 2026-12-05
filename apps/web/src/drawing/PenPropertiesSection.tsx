"use client";

import { cn } from "@outpost/ui/lib/utils";
import {
  PEN_MAX_WIDTH,
  PEN_MIN_WIDTH,
  PEN_WIDTH_PRESETS,
  clampPenOpacity,
  clampPenWidth,
  getStrokePreviewDiameter,
  type PenStylePatch,
} from "./pen-properties";

export interface PenPropertiesSectionProps {
  strokeWidth: number;
  strokeColor: string;
  opacity: number;
  colorPresets: readonly string[];
  onChange: (patch: PenStylePatch) => void;
}

export function PenPropertiesSection({
  strokeWidth,
  strokeColor,
  opacity,
  colorPresets,
  onChange,
}: PenPropertiesSectionProps) {
  const normalizedWidth = clampPenWidth(strokeWidth);
  const normalizedOpacity = clampPenOpacity(opacity);

  return (
    <div className="space-y-3 pb-0.5">
      {/* Stroke size: single horizontal preset strip + borderless custom px input */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-muted-foreground">Size</span>
          <label className="flex items-center gap-0.5 text-muted-foreground">
            <input
              type="number"
              aria-label="Custom pen width"
              min={PEN_MIN_WIDTH}
              max={PEN_MAX_WIDTH}
              step={0.5}
              value={normalizedWidth}
              onChange={(e) => {
                const parsed = parseFloat(e.target.value);
                if (Number.isFinite(parsed)) {
                  onChange({ strokeWidth: clampPenWidth(parsed) });
                }
              }}
              className="type-meta w-10 border-b border-transparent bg-transparent text-right text-[11px] text-foreground tabular-nums outline-none hover:border-hairline focus:border-brand"
            />
            <span className="text-[10px]">px</span>
          </label>
        </div>

        <div className="grid grid-cols-6 gap-0.5" role="radiogroup" aria-label="Pen size presets">
          {PEN_WIDTH_PRESETS.map((preset) => {
            const active = Math.abs(normalizedWidth - preset) < 0.05;
            const dotSize = getStrokePreviewDiameter(preset);
            return (
              <button
                key={preset}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={`${preset}px`}
                title={`${preset} px`}
                onClick={() => onChange({ strokeWidth: preset })}
                className={cn(
                  "flex h-9 flex-col items-center justify-between border-b-2 px-1 py-1 transition-colors outline-none focus-visible:ring-1 focus-visible:ring-brand",
                  active
                    ? "rounded-t-md border-brand bg-brand/10 text-brand"
                    : "rounded-md border-transparent text-muted-foreground hover:bg-sunken/70 hover:text-foreground",
                )}
              >
                <span className="flex h-3.5 items-center justify-center">
                  <span
                    aria-hidden
                    style={{
                      width: dotSize,
                      height: dotSize,
                      backgroundColor: active ? "var(--accent-blue)" : strokeColor,
                    }}
                    className="rounded-full"
                  />
                </span>
                <span className="type-meta text-[10px] leading-none tabular-nums">{preset}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Color: compact circular swatches in one horizontal row */}
      <div className="space-y-2 border-t border-hairline/60 pt-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-medium text-muted-foreground">Color</span>
          <input
            type="text"
            aria-label="Pen color hex"
            value={strokeColor.toUpperCase()}
            onChange={(e) => onChange({ strokeColor: e.target.value })}
            className="type-meta w-16 border-b border-transparent bg-transparent text-right text-[11px] text-foreground outline-none hover:border-hairline focus:border-brand"
          />
        </div>

        <div className="flex items-center justify-between gap-1 px-0.5 py-0.5">
          <label
            title="Custom color"
            className="relative flex size-[18px] shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-full ring-1 ring-hairline transition-transform hover:scale-105"
          >
            <input
              type="color"
              aria-label="Pen color picker"
              value={strokeColor}
              onChange={(e) => onChange({ strokeColor: e.target.value })}
              className="absolute -inset-1 size-7 cursor-pointer border-0 bg-transparent p-0"
            />
          </label>
          {colorPresets.map((c) => {
            const active = strokeColor.toLowerCase() === c.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                aria-label={`Pen preset ${c}`}
                onClick={() => onChange({ strokeColor: c })}
                style={{ backgroundColor: c }}
                className={cn(
                  "size-[18px] shrink-0 rounded-full transition-transform hover:scale-105 outline-none focus-visible:ring-2 focus-visible:ring-brand",
                  active
                    ? "ring-2 ring-brand ring-offset-1 ring-offset-surface"
                    : "ring-1 ring-black/10 dark:ring-white/15",
                )}
              />
            );
          })}
        </div>
      </div>

      {/* Opacity: compact horizontal slider with right-aligned percentage */}
      <div className="flex items-center gap-2.5 border-t border-hairline/60 pt-3 text-[11px]">
        <span className="w-11 shrink-0 font-medium text-muted-foreground">Opacity</span>
        <input
          type="range"
          aria-label="Pen opacity"
          min={0}
          max={100}
          value={normalizedOpacity}
          onChange={(e) => onChange({ opacity: clampPenOpacity(Number(e.target.value)) })}
          className="h-1 flex-1 cursor-pointer accent-[var(--accent-blue)]"
        />
        <span className="type-meta w-8 text-right text-muted-foreground tabular-nums">
          {normalizedOpacity}%
        </span>
      </div>
    </div>
  );
}
