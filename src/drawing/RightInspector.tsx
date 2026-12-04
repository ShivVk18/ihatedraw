"use client";

import { useState } from "react";
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Minus,
  Plus,
  SlidersHorizontal,
  Square,
  X,
} from "lucide-react";
import type { ExcalidrawElement } from "@/drawing/canvas-types";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { PenPropertiesSection } from "./PenPropertiesSection";
import { toFreeDrawElementPatch, type PenStylePatch } from "./pen-properties";
import { ReferenceAttachments } from "./ReferenceAttachments";

export interface RightInspectorProps {
  selectedElements: readonly ExcalidrawElement[];
  allElements?: readonly ExcalidrawElement[];
  onUpdateSelected: (patch: Record<string, unknown>) => void;
  onReorderSelected: (direction: "forward" | "backward") => void;
  onAlignSelected: (axis: "left" | "center-h" | "right" | "top" | "center-v" | "bottom") => void;
  onDistributeSelected: (axis: "horizontal" | "vertical") => void;
  activeTool?: string;
  toolStrokeWidth?: number;
  toolStrokeColor?: string;
  toolOpacity?: number;
  onUpdateToolStyle?: (patch: PenStylePatch) => void;
  readOnly?: boolean;
}

const STROKE_PRESETS = ["#2B2A28", "#77756F", "#C94832", "#B5771C", "#3B7A4B", "#2F8A86", "#5D7189"];
const FILL_PRESETS = ["transparent", "#FFFFFF", "#F8F6F2", "#FCE8E1", "#FEF3C7", "#E3F1E8", "#E6EEF5"];

function InspectorSection({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-hairline/70 py-2.5 last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-[12px] font-semibold text-foreground"
      >
        <span>{title}</span>
        {open ? <ChevronDown className="size-3.5 text-muted-foreground" /> : <ChevronRight className="size-3.5 text-muted-foreground" />}
      </button>
      {open && <div className="mt-2.5 space-y-2.5">{children}</div>}
    </div>
  );
}

function NumericBox({
  prefix,
  value,
  suffix,
  onCommit,
}: {
  prefix: string;
  value: number;
  suffix?: string;
  onCommit: (next: number) => void;
}) {
  return (
    <label className="flex h-7 items-center justify-between rounded-md border border-hairline bg-background px-2 text-[11.5px]">
      <span className="type-meta text-muted-foreground">{prefix}</span>
      <span className="flex items-center gap-0.5">
        <input
          type="number"
          value={Math.round(value)}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onCommit(n);
          }}
          className="type-meta w-12 bg-transparent text-right text-foreground outline-none"
        />
        {suffix && <span className="type-meta text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  );
}

export function RightInspector({
  selectedElements,
  onUpdateSelected,
  onReorderSelected,
  onAlignSelected,
  activeTool,
  toolStrokeWidth = 2,
  toolStrokeColor = "#2B2A28",
  toolOpacity = 100,
  onUpdateToolStyle,
  readOnly = false,
}: RightInspectorProps) {
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const contextKey =
    selectedElements.length > 0
      ? selectedElements.map((e) => e.id).join(",")
      : activeTool ?? "";

  const hasSelection = selectedElements.length > 0 && !readOnly && activeTool !== "hand";
  const isPenToolActive = !hasSelection && !readOnly && (activeTool === "freedraw" || activeTool === "marker");
  if ((!hasSelection && !isPenToolActive) || dismissedKey === contextKey) return null;

  const first = selectedElements[0];
  const types = new Set(selectedElements.map((e) => e.type));
  const hasClosedShape =
    types.has("rectangle") ||
    types.has("squircle") ||
    types.has("pill") ||
    types.has("ellipse") ||
    types.has("diamond") ||
    types.has("triangle") ||
    types.has("hexagon") ||
    types.has("star") ||
    types.has("sticky");
  const hasStrokeShape =
    hasClosedShape || types.has("arrow") || types.has("line") || types.has("freedraw");
  const hasRoundable = types.has("rectangle") || types.has("diamond");
  const hasText = types.has("text");
  const hasImage = types.has("image");
  const hasConnector = types.has("arrow") || types.has("line");
  const isOnlyFreeDrawSelected = hasSelection && types.size === 1 && types.has("freedraw");

  return (
    <aside
      aria-label="Inspector"
      data-testid="right-inspector"
      className="pointer-events-auto absolute top-3 right-3 z-10 flex max-h-[calc(100vh-10rem)] w-[256px] flex-col overflow-hidden rounded-xl border border-hairline bg-surface shadow-card select-none"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-hairline px-3.5 py-2.5 text-[12px] font-medium text-foreground">
        <span className="flex items-center gap-1.5">
          <SlidersHorizontal className="size-3.5 text-brand-ink" />
          <span>Properties</span>
        </span>
        <button
          type="button"
          aria-label="Close properties"
          onClick={() => setDismissedKey(contextKey)}
          className="grid size-5 place-items-center rounded text-muted-foreground hover:bg-sunken hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {/* Pen / Marker Tool Options (when drawing freehand without selection) */}
      {isPenToolActive && (
        <ScrollArea className="flex-1">
          <div className="px-3.5 py-2 text-[12px]">
            <InspectorSection title={activeTool === "marker" ? "Marker" : "Pen"} defaultOpen>
              <PenPropertiesSection
                strokeWidth={toolStrokeWidth}
                strokeColor={toolStrokeColor}
                opacity={toolOpacity}
                colorPresets={STROKE_PRESETS}
                onChange={(patch) => onUpdateToolStyle?.(patch)}
              />
            </InspectorSection>
          </div>
        </ScrollArea>
      )}

      {/* Properties Tab */}
      {hasSelection && first && (
        <ScrollArea className="flex-1">
          <div className="px-3.5 py-2 text-[12px]">
            {/* Selected Object Header */}
            <div className="flex items-center justify-between border-b border-hairline/70 pb-2">
              <div className="flex items-center gap-2 font-medium text-foreground">
                <Square className="size-3.5 text-muted-foreground" />
                <span className="capitalize">
                  {selectedElements.length > 1 ? `${selectedElements.length} objects` : first.type}
                </span>
              </div>
              <span className="type-meta text-muted-foreground">{first.locked ? "Locked" : ""}</span>
            </div>

            {/* Appearance */}
            <InspectorSection title="Appearance">
              {isOnlyFreeDrawSelected ? (
                <PenPropertiesSection
                  strokeWidth={first.strokeWidth}
                  strokeColor={first.strokeColor}
                  opacity={first.opacity}
                  colorPresets={STROKE_PRESETS}
                  onChange={(patch) => onUpdateSelected(toFreeDrawElementPatch(patch))}
                />
              ) : (
                <>
              {hasClosedShape && (
                <div className="flex items-center justify-between gap-2">
                  <span className="w-12 text-muted-foreground">Fill</span>
                  <div className="flex flex-1 items-center gap-1.5 rounded-md border border-hairline bg-background px-2 py-1">
                    <input
                      type="color"
                      aria-label="Fill color picker"
                      value={first.backgroundColor === "transparent" ? "#ffffff" : first.backgroundColor}
                      onChange={(e) => onUpdateSelected({ backgroundColor: e.target.value, fillStyle: "solid" })}
                      className="size-4 cursor-pointer rounded border-0 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      aria-label="Fill hex"
                      value={first.backgroundColor.toUpperCase()}
                      onChange={(e) => onUpdateSelected({ backgroundColor: e.target.value, fillStyle: "solid" })}
                      className="type-meta w-full bg-transparent text-foreground outline-none"
                    />
                  </div>
                </div>
              )}

              {hasClosedShape && (
                <div className="flex items-center justify-end gap-1.5">
                  {FILL_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Fill preset ${c}`}
                      onClick={() => onUpdateSelected({ backgroundColor: c, fillStyle: first.fillStyle === "glass" ? "glass" : "solid" })}
                      style={{ backgroundColor: c === "transparent" ? "transparent" : c }}
                      className={cn(
                        "size-[18px] rounded-full transition-transform hover:scale-105",
                        first.backgroundColor === c
                          ? "ring-2 ring-[#C94F36] ring-offset-1 ring-offset-surface"
                          : "ring-1 ring-hairline",
                      )}
                    />
                  ))}
                </div>
              )}

              {hasClosedShape && (
                <div className="flex items-center justify-between gap-2">
                  <span className="w-12 text-muted-foreground">Style</span>
                  <div className="grid flex-1 grid-cols-4 gap-1 rounded-md border border-hairline bg-background p-0.5">
                    {(
                      [
                        { id: "solid", label: "Solid" },
                        { id: "hachure", label: "Lines" },
                        { id: "cross-hatch", label: "Cross" },
                        { id: "glass", label: "Glass" },
                      ] as const
                    ).map((fs) => (
                      <button
                        key={fs.id}
                        type="button"
                        onClick={() =>
                          onUpdateSelected({
                            fillStyle: fs.id,
                            ...(fs.id === "glass" && first.backgroundColor === "transparent"
                              ? { backgroundColor: "#6366f1" }
                              : {}),
                          })
                        }
                        className={cn(
                          "h-6 rounded text-[11px] font-medium transition-colors",
                          first.fillStyle === fs.id
                            ? "bg-brand-soft text-brand-ink"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {fs.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!hasImage && (
                <div className="flex items-center justify-between gap-2">
                  <span className="w-12 text-muted-foreground">Stroke</span>
                  <div className="flex flex-1 items-center gap-1.5">
                    <div className="flex flex-1 items-center gap-1.5 rounded-md border border-hairline bg-background px-2 py-1">
                      <input
                        type="color"
                        aria-label="Stroke color picker"
                        value={first.strokeColor}
                        onChange={(e) => onUpdateSelected({ strokeColor: e.target.value })}
                        className="size-4 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <input
                        type="text"
                        aria-label="Stroke hex"
                        value={first.strokeColor.toUpperCase()}
                        onChange={(e) => onUpdateSelected({ strokeColor: e.target.value })}
                        className="type-meta w-full bg-transparent text-foreground outline-none"
                      />
                    </div>
                    {hasStrokeShape && (
                      <select
                        aria-label="Stroke width"
                        value={first.strokeWidth}
                        onChange={(e) => onUpdateSelected({ strokeWidth: Number(e.target.value) })}
                        className="type-meta h-7 rounded-md border border-hairline bg-background px-1.5 text-foreground outline-none"
                      >
                        <option value={1}>1 px</option>
                        <option value={2}>2 px</option>
                        <option value={4}>4 px</option>
                      </select>
                    )}
                  </div>
                </div>
              )}

              {!hasImage && (
                <div className="flex items-center justify-end gap-1.5">
                  {STROKE_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Stroke preset ${c}`}
                      onClick={() => onUpdateSelected({ strokeColor: c })}
                      style={{ backgroundColor: c }}
                      className={cn(
                        "size-[18px] rounded-full transition-transform hover:scale-105",
                        first.strokeColor.toLowerCase() === c.toLowerCase()
                          ? "ring-2 ring-[#C94F36] ring-offset-1 ring-offset-surface"
                          : "ring-1 ring-black/10 dark:ring-white/15",
                      )}
                    />
                  ))}
                </div>
              )}

              {hasRoundable && (
                <div className="flex items-center justify-between gap-2">
                  <span className="w-12 text-muted-foreground">Radius</span>
                  <input
                    type="range"
                    aria-label="Corner radius"
                    min={0}
                    max={1}
                    step={1}
                    value={first.roundness ? 1 : 0}
                    onChange={(e) =>
                      onUpdateSelected({ roundness: Number(e.target.value) === 1 ? { type: 3 } : null })
                    }
                    className="flex-1 accent-[var(--brand)]"
                  />
                  <span className="type-meta w-10 text-right text-muted-foreground">
                    {first.roundness ? "12 px" : "0 px"}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <span className="w-12 text-muted-foreground">Opacity</span>
                <input
                  type="range"
                  aria-label="Opacity"
                  min={10}
                  max={100}
                  step={5}
                  value={first.opacity}
                  onChange={(e) => onUpdateSelected({ opacity: Number(e.target.value) })}
                  className="flex-1 accent-[var(--brand)]"
                />
                <span className="type-meta w-10 text-right text-muted-foreground">{first.opacity}%</span>
              </div>
                </>
              )}
            </InspectorSection>

            {/* Text */}
            {hasText && "fontSize" in first && (
              <InspectorSection title="Text">
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Font family"
                    value={"fontFamily" in first ? first.fontFamily : 2}
                    onChange={(e) => onUpdateSelected({ fontFamily: Number(e.target.value) })}
                    className="h-7 rounded-md border border-hairline bg-background px-2 text-[11.5px] text-foreground outline-none"
                  >
                    <option value={2}>Sans</option>
                    <option value={6}>Display</option>
                    <option value={3}>Mono</option>
                    <option value={5}>Sketch</option>
                  </select>
                  <select
                    aria-label="Font weight"
                    value={
                      ((first.customData as Record<string, unknown> | undefined)?.fontWeight as string | undefined) ??
                      "medium"
                    }
                    onChange={(e) =>
                      onUpdateSelected({ customData: { ...(first.customData ?? {}), fontWeight: e.target.value } })
                    }
                    className="h-7 rounded-md border border-hairline bg-background px-2 text-[11.5px] text-foreground outline-none"
                  >
                    <option value="regular">Regular</option>
                    <option value="medium">Medium</option>
                    <option value="bold">Bold</option>
                  </select>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center rounded-md border border-hairline bg-background">
                    <span className="type-meta px-2 text-foreground">{Math.round(first.fontSize ?? 18)} px</span>
                    <button
                      type="button"
                      aria-label="Decrease font size"
                      onClick={() => onUpdateSelected({ fontSize: Math.max(10, (first.fontSize ?? 18) - 2) })}
                      className="grid size-7 place-items-center border-l border-hairline text-muted-foreground hover:text-foreground"
                    >
                      <Minus className="size-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Increase font size"
                      onClick={() => onUpdateSelected({ fontSize: Math.min(64, (first.fontSize ?? 18) + 2) })}
                      className="grid size-7 place-items-center border-l border-hairline text-muted-foreground hover:text-foreground"
                    >
                      <Plus className="size-3" />
                    </button>
                  </div>

                  {"textAlign" in first && (
                    <div className="flex items-center rounded-md border border-hairline bg-background p-0.5">
                      {[
                        { id: "left", icon: AlignLeft },
                        { id: "center", icon: AlignCenter },
                        { id: "right", icon: AlignRight },
                      ].map((al) => {
                        const Icon = al.icon;
                        return (
                          <button
                            key={al.id}
                            type="button"
                            aria-label={`Align ${al.id}`}
                            onClick={() => onUpdateSelected({ textAlign: al.id })}
                            className={cn(
                              "grid size-6 place-items-center rounded",
                              first.textAlign === al.id
                                ? "bg-brand-soft text-brand-ink"
                                : "text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <Icon className="size-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Line height"
                    value={"lineHeight" in first ? first.lineHeight : 1.25}
                    onChange={(e) => onUpdateSelected({ lineHeight: Number(e.target.value) })}
                    className="type-meta h-7 rounded-md border border-hairline bg-background px-2 text-foreground outline-none"
                  >
                    <option value={1.15}>LH 1.15</option>
                    <option value={1.25}>LH 1.25</option>
                    <option value={1.5}>LH 1.50</option>
                  </select>
                  <select
                    aria-label="Letter spacing"
                    value={
                      ((first.customData as Record<string, unknown> | undefined)?.letterSpacing as number | undefined) ??
                      0
                    }
                    onChange={(e) =>
                      onUpdateSelected({
                        customData: { ...(first.customData ?? {}), letterSpacing: Number(e.target.value) },
                      })
                    }
                    className="type-meta h-7 rounded-md border border-hairline bg-background px-2 text-foreground outline-none"
                  >
                    <option value={-0.02}>Tight</option>
                    <option value={0}>Normal</option>
                    <option value={0.04}>Wide</option>
                  </select>
                </div>
              </InspectorSection>
            )}

            {/* Connector */}
            {hasConnector && "endArrowhead" in first && (
              <InspectorSection title="Connector">
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Connector routing"
                    value={"elbowed" in first && first.elbowed ? "elbow" : "straight"}
                    onChange={(e) => onUpdateSelected({ elbowed: e.target.value === "elbow" })}
                    className="h-7 rounded-md border border-hairline bg-background px-2 text-[11.5px] text-foreground outline-none"
                  >
                    <option value="straight">Straight</option>
                    <option value="elbow">Elbowed</option>
                  </select>
                  <select
                    aria-label="Line style"
                    value={first.strokeStyle}
                    onChange={(e) => onUpdateSelected({ strokeStyle: e.target.value })}
                    className="h-7 rounded-md border border-hairline bg-background px-2 text-[11.5px] text-foreground outline-none"
                  >
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="dotted">Dotted</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="Start arrowhead"
                    value={first.startArrowhead ?? "none"}
                    onChange={(e) =>
                      onUpdateSelected({ startArrowhead: e.target.value === "none" ? null : e.target.value })
                    }
                    className="h-7 rounded-md border border-hairline bg-background px-2 text-[11.5px] text-foreground outline-none"
                  >
                    <option value="none">Start: None</option>
                    <option value="arrow">Start: Arrow</option>
                  </select>
                  <select
                    aria-label="End arrowhead"
                    value={first.endArrowhead ?? "none"}
                    onChange={(e) =>
                      onUpdateSelected({ endArrowhead: e.target.value === "none" ? null : e.target.value })
                    }
                    className="h-7 rounded-md border border-hairline bg-background px-2 text-[11.5px] text-foreground outline-none"
                  >
                    <option value="arrow">End: Arrow</option>
                    <option value="none">End: None</option>
                  </select>
                </div>
                <div className="type-meta flex items-center justify-between rounded border border-hairline bg-background px-2 py-1 text-muted-foreground">
                  <span>Start: {first.startBinding ? "Bound" : "Free"}</span>
                  <span>End: {first.endBinding ? "Bound" : "Free"}</span>
                </div>
              </InspectorSection>
            )}

            {/* Image */}
            {hasImage && (
              <InspectorSection title="Image">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdateSelected({ crop: null })}
                    className="h-7 rounded-md border border-hairline bg-background text-[11.5px] text-foreground hover:bg-sunken"
                  >
                    Reset crop
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSelected({ scale: [1, 1] })}
                    className="h-7 rounded-md border border-hairline bg-background text-[11.5px] text-foreground hover:bg-sunken"
                  >
                    Fit 1:1
                  </button>
                </div>
              </InspectorSection>
            )}

            {/* Position & Size */}
            <InspectorSection title="Position & Size">
              <div className="grid grid-cols-2 gap-1.5">
                <NumericBox prefix="X" value={first.x} onCommit={(x) => onUpdateSelected({ x })} />
                <NumericBox prefix="Y" value={first.y} onCommit={(y) => onUpdateSelected({ y })} />
                <NumericBox
                  prefix="W"
                  value={first.width}
                  onCommit={(width) => onUpdateSelected({ width: Math.max(12, width) })}
                />
                <NumericBox
                  prefix="H"
                  value={first.height}
                  onCommit={(height) => onUpdateSelected({ height: Math.max(12, height) })}
                />
                <NumericBox
                  prefix="↻"
                  suffix="°"
                  value={(first.angle * 180) / Math.PI}
                  onCommit={(deg) => onUpdateSelected({ angle: (deg * Math.PI) / 180 })}
                />
              </div>
            </InspectorSection>

            {/* Arrange */}
            <InspectorSection title="Arrange">
              {selectedElements.length > 1 && (
                <div className="grid grid-cols-4 gap-1">
                  <button
                    type="button"
                    aria-label="Align left"
                    onClick={() => onAlignSelected("left")}
                    className="grid h-7 place-items-center rounded-md border border-hairline bg-background text-muted-foreground hover:text-foreground"
                  >
                    <AlignLeft className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Align horizontal center"
                    onClick={() => onAlignSelected("center-h")}
                    className="grid h-7 place-items-center rounded-md border border-hairline bg-background text-muted-foreground hover:text-foreground"
                  >
                    <AlignHorizontalJustifyCenter className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Align right"
                    onClick={() => onAlignSelected("right")}
                    className="grid h-7 place-items-center rounded-md border border-hairline bg-background text-muted-foreground hover:text-foreground"
                  >
                    <AlignRight className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Align vertical center"
                    onClick={() => onAlignSelected("center-v")}
                    className="grid h-7 place-items-center rounded-md border border-hairline bg-background text-muted-foreground hover:text-foreground"
                  >
                    <AlignVerticalJustifyCenter className="size-3.5" />
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onReorderSelected("forward")}
                  className="flex h-7 items-center justify-center gap-1 rounded-md border border-hairline bg-background text-[11.5px] text-foreground hover:bg-sunken"
                >
                  <ArrowUp className="size-3" /> Forward
                </button>
                <button
                  type="button"
                  onClick={() => onReorderSelected("backward")}
                  className="flex h-7 items-center justify-center gap-1 rounded-md border border-hairline bg-background text-[11.5px] text-foreground hover:bg-sunken"
                >
                  <ArrowDown className="size-3" /> Backward
                </button>
              </div>
            </InspectorSection>

            <ReferenceAttachments
              element={first}
              onUpdateCustomData={(customData) => onUpdateSelected({ customData })}
            />
          </div>
        </ScrollArea>
      )}
    </aside>
  );
}
