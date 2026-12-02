"use client";

import { useState } from "react";
import {
  AlignCenter,
  AlignHorizontalJustifyCenter,
  AlignHorizontalSpaceAround,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowUp,
  Layers,
  Loader2,
  SlidersHorizontal,
  Wand2,
  X,
} from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { AI_PROVIDERS, useBYOKStore } from "@/ai/key-store";
import { generateStructuredDiagram } from "@/ai/providers";
import { compileStructuredDiagram, summarizeElementsForAI } from "@/ai/compiler";
import { ReferenceAttachments } from "./ReferenceAttachments";

export type InspectorTab = "properties" | "layers" | "ai";

const STROKE_SWATCHES = [
  "#181614",
  "#6b655c",
  "#d44627",
  "#b5771c",
  "#3b7a4b",
  "#2f8a86",
  "#5d7189",
  "#94566f",
];

const FILL_SWATCHES = [
  "transparent",
  "#ffffff",
  "#ece8e0",
  "#fae9e4",
  "#fef3c7",
  "#e3f1e8",
  "#e6eef5",
  "#f4e8ee",
];

export interface RightInspectorProps {
  selectedElements: readonly ExcalidrawElement[];
  allElements: readonly ExcalidrawElement[];
  layersOpen: boolean;
  activeTab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  onCloseLayers: () => void;
  onUpdateSelected: (patch: Record<string, unknown>) => void;
  onReorderSelected: (direction: "forward" | "backward") => void;
  onAlignSelected: (axis: "left" | "center-h" | "right" | "top" | "center-v" | "bottom") => void;
  onDistributeSelected: (axis: "horizontal" | "vertical") => void;
  onSelectElement: (id: string) => void;
  onApplyAiElements: (elements: ExcalidrawElement[], mode?: "append" | "replace_selected") => void;
  readOnly?: boolean;
}

function elementLabel(el: ExcalidrawElement): string {
  if (el.type === "text" && "text" in el && typeof el.text === "string" && el.text.trim()) {
    return el.text.trim().slice(0, 26);
  }
  return el.type.charAt(0).toUpperCase() + el.type.slice(1);
}

function NumericField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (next: number) => void;
}) {
  return (
    <label className="flex items-center justify-between rounded border border-hairline bg-sunken/40 px-1.5 py-1 text-[11px]">
      <span className="font-mono text-[10px] text-faint">{label}</span>
      <input
        type="number"
        value={Math.round(value)}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onCommit(n);
        }}
        className="w-12 bg-transparent text-right font-mono text-[11px] tabular-nums text-foreground outline-none"
      />
    </label>
  );
}

export function RightInspector({
  selectedElements,
  allElements,
  layersOpen,
  activeTab,
  onTabChange,
  onCloseLayers,
  onUpdateSelected,
  onReorderSelected,
  onAlignSelected,
  onDistributeSelected,
  onSelectElement,
  onApplyAiElements,
  readOnly = false,
}: RightInspectorProps) {
  const [aiAction, setAiAction] = useState<"edit" | "expand" | "restyle" | "explain">("edit");
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);

  const { activeProvider, keys, models, customBaseUrl } = useBYOKStore();

  const hasSelection = selectedElements.length > 0 && !readOnly;
  const visible = hasSelection || layersOpen;
  if (!visible) return null;

  const effectiveTab: InspectorTab =
    !hasSelection ? "layers" : activeTab;

  const first = selectedElements[0];
  const types = new Set(selectedElements.map((e) => e.type));
  const hasClosedShape = types.has("rectangle") || types.has("ellipse") || types.has("diamond");
  const hasStrokeShape =
    hasClosedShape || types.has("arrow") || types.has("line") || types.has("freedraw");
  const hasRoundable = types.has("rectangle") || types.has("diamond") || types.has("arrow") || types.has("line");
  const hasText = types.has("text");
  const hasImage = types.has("image");
  const hasConnector = types.has("arrow") || types.has("line");

  const visibleObjects = allElements.filter((el) => !el.isDeleted).slice().reverse();

  const runContextualAi = async () => {
    if (!hasSelection) return;
    if (activeProvider !== "custom" && !keys[activeProvider]?.trim()) {
      setAiError(`Add your ${AI_PROVIDERS[activeProvider].label} key in AI Create first.`);
      return;
    }
    setAiBusy(true);
    setAiError(null);
    setAiExplanation(null);
    try {
      const structured = await generateStructuredDiagram({
        provider: activeProvider,
        apiKey: keys[activeProvider],
        model: models[activeProvider],
        customBaseUrl,
        mode: aiAction,
        prompt: aiPrompt.trim() || `${aiAction} the selected elements`,
        contextSummary: summarizeElementsForAI(selectedElements),
      });
      if (aiAction === "explain" || structured.explanation) {
        setAiExplanation(structured.explanation ?? "No explanation returned.");
      } else {
        const compiled = compileStructuredDiagram(structured, aiAction);
        onApplyAiElements(
          compiled.allElements,
          aiAction === "edit" || aiAction === "restyle" ? "replace_selected" : "append",
        );
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "AI edit failed");
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <aside
      aria-label="Inspector"
      data-testid="right-inspector"
      className="z-10 flex h-full w-[264px] shrink-0 flex-col overflow-hidden border-l border-hairline bg-surface select-none"
    >
      {/* Header / Contextual Tabs */}
      <div className="flex items-center justify-between border-b border-hairline px-2 py-1.5">
        <div className="flex items-center gap-0.5">
          {hasSelection && (
            <button
              type="button"
              onClick={() => onTabChange("properties")}
              className={cn(
                "flex items-center gap-1 rounded px-2 py-1 text-[11.5px] font-medium transition-colors",
                effectiveTab === "properties"
                  ? "bg-sunken text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <SlidersHorizontal className="size-3" />
              Properties
            </button>
          )}
          <button
            type="button"
            onClick={() => onTabChange("layers")}
            className={cn(
              "flex items-center gap-1 rounded px-2 py-1 text-[11.5px] font-medium transition-colors",
              effectiveTab === "layers"
                ? "bg-sunken text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Layers className="size-3" />
            Layers
          </button>
          {hasSelection && (
            <button
              type="button"
              onClick={() => onTabChange("ai")}
              className={cn(
                "flex items-center gap-1 rounded px-2 py-1 text-[11.5px] font-medium transition-colors",
                effectiveTab === "ai"
                  ? "bg-brand-soft text-brand-ink"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Wand2 className="size-3" />
              AI
            </button>
          )}
        </div>

        {!hasSelection && layersOpen && (
          <button
            type="button"
            aria-label="Close inspector"
            onClick={onCloseLayers}
            className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-sunken hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {/* Properties Tab (Object selected) */}
      {effectiveTab === "properties" && hasSelection && first && (
        <ScrollArea className="flex-1">
          <div className="space-y-3.5 p-3 text-[12px]">
            {/* Position, Dimensions & Rotation */}
            <div>
              <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                Transform
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <NumericField label="X" value={first.x} onCommit={(x) => onUpdateSelected({ x })} />
                <NumericField label="Y" value={first.y} onCommit={(y) => onUpdateSelected({ y })} />
                <NumericField
                  label="W"
                  value={first.width}
                  onCommit={(width) => onUpdateSelected({ width: Math.max(12, width) })}
                />
                <NumericField
                  label="H"
                  value={first.height}
                  onCommit={(height) => onUpdateSelected({ height: Math.max(12, height) })}
                />
                <NumericField
                  label="°"
                  value={(first.angle * 180) / Math.PI}
                  onCommit={(deg) => onUpdateSelected({ angle: (deg * Math.PI) / 180 })}
                />
              </div>
            </div>

            {/* Alignment & Distribution (when 2+ selected) */}
            {selectedElements.length > 1 && (
              <div>
                <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                  Align &amp; Distribute
                </div>
                <div className="grid grid-cols-5 gap-1">
                  <button
                    type="button"
                    aria-label="Align left"
                    onClick={() => onAlignSelected("left")}
                    className="grid h-7 place-items-center rounded border border-hairline text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    <AlignLeft className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Align horizontal center"
                    onClick={() => onAlignSelected("center-h")}
                    className="grid h-7 place-items-center rounded border border-hairline text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    <AlignHorizontalJustifyCenter className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Align right"
                    onClick={() => onAlignSelected("right")}
                    className="grid h-7 place-items-center rounded border border-hairline text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    <AlignRight className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Align vertical center"
                    onClick={() => onAlignSelected("center-v")}
                    className="grid h-7 place-items-center rounded border border-hairline text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    <AlignVerticalJustifyCenter className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Distribute horizontally"
                    onClick={() => onDistributeSelected("horizontal")}
                    className="grid h-7 place-items-center rounded border border-hairline text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    <AlignHorizontalSpaceAround className="size-3.5" />
                  </button>
                </div>
                {selectedElements.length > 2 && (
                  <button
                    type="button"
                    onClick={() => onDistributeSelected("vertical")}
                    className="mt-1 flex h-7 w-full items-center justify-center gap-1.5 rounded border border-hairline text-[11px] text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    <AlignVerticalSpaceAround className="size-3.5" /> Distribute vertically
                  </button>
                )}
              </div>
            )}

            {/* Stroke / Text Color */}
            {!hasImage && (
              <div>
                <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                  {hasText && !hasStrokeShape ? "Color" : "Stroke"}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {STROKE_SWATCHES.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Stroke ${color}`}
                      onClick={() => onUpdateSelected({ strokeColor: color })}
                      style={{ backgroundColor: color }}
                      className={cn(
                        "size-5 rounded border border-hairline transition-transform hover:scale-105",
                        first.strokeColor === color && "ring-2 ring-brand ring-offset-1 ring-offset-surface",
                      )}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Fill Color */}
            {hasClosedShape && (
              <div>
                <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                  Fill
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {FILL_SWATCHES.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Fill ${color}`}
                      onClick={() => onUpdateSelected({ backgroundColor: color, fillStyle: "solid" })}
                      style={{
                        backgroundColor: color === "transparent" ? "transparent" : color,
                        backgroundImage:
                          color === "transparent"
                            ? "linear-gradient(45deg, var(--hairline) 25%, transparent 25%, transparent 75%, var(--hairline) 75%)"
                            : undefined,
                        backgroundSize: color === "transparent" ? "6px 6px" : undefined,
                      }}
                      className={cn(
                        "size-5 rounded border border-hairline transition-transform hover:scale-105",
                        first.backgroundColor === color && "ring-2 ring-brand ring-offset-1 ring-offset-surface",
                      )}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Stroke Width & Style */}
            {hasStrokeShape && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                    Width
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {[1, 2, 4].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onUpdateSelected({ strokeWidth: w })}
                        className={cn(
                          "h-7 rounded border text-[11px] font-medium",
                          first.strokeWidth === w
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                    Style
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(["solid", "dashed", "dotted"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => onUpdateSelected({ strokeStyle: st })}
                        className={cn(
                          "h-7 rounded border text-[10.5px]",
                          first.strokeStyle === st
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {st === "solid" ? "—" : st === "dashed" ? "--" : "··"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Connector Routing, Arrowheads & Connection Points */}
            {hasConnector && "endArrowhead" in first && (
              <div className="space-y-2.5">
                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                    Routing
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => onUpdateSelected({ elbowed: false })}
                      className={cn(
                        "h-7 rounded border text-[11px]",
                        !("elbowed" in first && first.elbowed)
                          ? "border-brand bg-brand-soft text-brand-ink"
                          : "border-hairline text-muted-foreground",
                      )}
                    >
                      Straight
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSelected({ elbowed: true })}
                      className={cn(
                        "h-7 rounded border text-[11px]",
                        "elbowed" in first && first.elbowed
                          ? "border-brand bg-brand-soft text-brand-ink"
                          : "border-hairline text-muted-foreground",
                      )}
                    >
                      Elbowed
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-1 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                      Start
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => onUpdateSelected({ startArrowhead: null })}
                        className={cn(
                          "h-7 rounded border text-[10.5px]",
                          first.startArrowhead === null
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground",
                        )}
                      >
                        None
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSelected({ startArrowhead: "arrow" })}
                        className={cn(
                          "h-7 rounded border text-[10.5px]",
                          first.startArrowhead === "arrow"
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground",
                        )}
                      >
                        Arrow
                      </button>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                      End
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      <button
                        type="button"
                        onClick={() => onUpdateSelected({ endArrowhead: "arrow" })}
                        className={cn(
                          "h-7 rounded border text-[10.5px]",
                          first.endArrowhead === "arrow"
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground",
                        )}
                      >
                        Arrow
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateSelected({ endArrowhead: null })}
                        className={cn(
                          "h-7 rounded border text-[10.5px]",
                          first.endArrowhead === null
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground",
                        )}
                      >
                        None
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded border border-hairline bg-sunken/40 px-2 py-1 font-mono text-[10px] text-muted-foreground">
                  <span>Start: {first.startBinding ? "Bound" : "Free"}</span>
                  <span>End: {first.endBinding ? "Bound" : "Free"}</span>
                </div>
              </div>
            )}

            {/* Corner Radius */}
            {hasRoundable && (
              <div>
                <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                  Corners
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => onUpdateSelected({ roundness: null })}
                    className={cn(
                      "h-7 rounded border text-[11px]",
                      first.roundness === null
                        ? "border-brand bg-brand-soft text-brand-ink"
                        : "border-hairline text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Sharp
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSelected({ roundness: { type: 3 } })}
                    className={cn(
                      "h-7 rounded border text-[11px]",
                      first.roundness !== null
                        ? "border-brand bg-brand-soft text-brand-ink"
                        : "border-hairline text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Rounded
                  </button>
                </div>
              </div>
            )}

            {/* Typography */}
            {hasText && "fontSize" in first && (
              <div className="space-y-2.5">
                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                    Font
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {[
                      { label: "Sans", family: 2 },
                      { label: "Round", family: 6 },
                      { label: "Mono", family: 3 },
                      { label: "Sketch", family: 5 },
                    ].map((f) => (
                      <button
                        key={f.label}
                        type="button"
                        onClick={() => onUpdateSelected({ fontFamily: f.family })}
                        className={cn(
                          "h-7 rounded border text-[10.5px]",
                          "fontFamily" in first && first.fontFamily === f.family
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                    Tracking
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { label: "Tight", value: -0.02 },
                      { label: "Normal", value: 0 },
                      { label: "Wide", value: 0.04 },
                    ].map((ls) => {
                      const currentLs =
                        ((first.customData as Record<string, unknown> | undefined)?.letterSpacing as number | undefined) ??
                        0;
                      return (
                        <button
                          key={ls.label}
                          type="button"
                          onClick={() =>
                            onUpdateSelected({
                              customData: { ...(first.customData ?? {}), letterSpacing: ls.value },
                            })
                          }
                          className={cn(
                            "h-7 rounded border text-[10.5px]",
                            currentLs === ls.value
                              ? "border-brand bg-brand-soft text-brand-ink"
                              : "border-hairline text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {ls.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                    Weight
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(["regular", "medium", "bold"] as const).map((w) => {
                      const currentWeight =
                        ((first.customData as Record<string, unknown> | undefined)?.fontWeight as string | undefined) ??
                        "regular";
                      return (
                        <button
                          key={w}
                          type="button"
                          onClick={() =>
                            onUpdateSelected({
                              customData: { ...(first.customData ?? {}), fontWeight: w },
                            })
                          }
                          className={cn(
                            "h-7 rounded border text-[11px] capitalize",
                            currentWeight === w
                              ? "border-brand bg-brand-soft text-brand-ink"
                              : "border-hairline text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {w}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                      Size
                    </div>
                    <div className="grid grid-cols-4 gap-0.5">
                      {[
                        { label: "S", size: 14 },
                        { label: "M", size: 18 },
                        { label: "L", size: 24 },
                        { label: "XL", size: 32 },
                      ].map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => onUpdateSelected({ fontSize: opt.size })}
                          className={cn(
                            "h-7 rounded border text-[10.5px] font-medium",
                            first.fontSize === opt.size
                              ? "border-brand bg-brand-soft text-brand-ink"
                              : "border-hairline text-muted-foreground",
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                      Line
                    </div>
                    <div className="grid grid-cols-3 gap-0.5">
                      {[1.15, 1.25, 1.5].map((lh) => (
                        <button
                          key={lh}
                          type="button"
                          onClick={() => onUpdateSelected({ lineHeight: lh })}
                          className={cn(
                            "h-7 rounded border text-[10px] tabular-nums",
                            "lineHeight" in first && first.lineHeight === lh
                              ? "border-brand bg-brand-soft text-brand-ink"
                              : "border-hairline text-muted-foreground",
                          )}
                        >
                          {lh}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                {"textAlign" in first && (
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                      Align
                    </div>
                    <div className="grid grid-cols-3 gap-1">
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
                              "grid h-7 place-items-center rounded border",
                              first.textAlign === al.id
                                ? "border-brand bg-brand-soft text-brand-ink"
                                : "border-hairline text-muted-foreground",
                            )}
                          >
                            <Icon className="size-3.5" />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Image Fit */}
            {hasImage && (
              <div>
                <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                  Image
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => onUpdateSelected({ crop: null })}
                    className="h-7 rounded border border-hairline text-[11px] text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    Reset crop
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSelected({ scale: [1, 1] })}
                    className="h-7 rounded border border-hairline text-[11px] text-muted-foreground hover:bg-sunken hover:text-foreground"
                  >
                    Reset scale
                  </button>
                </div>
              </div>
            )}

            {/* Opacity */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                <span>Opacity</span>
                <span className="font-mono tabular-nums text-foreground">{first.opacity}%</span>
              </div>
              <input
                type="range"
                aria-label="Opacity"
                min={10}
                max={100}
                step={5}
                value={first.opacity}
                onChange={(e) => onUpdateSelected({ opacity: Number(e.target.value) })}
                className="w-full accent-[var(--brand)]"
              />
            </div>

            {/* Layer Order */}
            <div>
              <div className="mb-1.5 text-[10.5px] font-semibold tracking-wider text-faint uppercase">
                Layer Order
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => onReorderSelected("forward")}
                  className="flex h-7 items-center justify-center gap-1 rounded border border-hairline text-[11px] text-foreground/80 hover:bg-sunken"
                >
                  <ArrowUp className="size-3" /> Forward
                </button>
                <button
                  type="button"
                  onClick={() => onReorderSelected("backward")}
                  className="flex h-7 items-center justify-center gap-1 rounded border border-hairline text-[11px] text-foreground/80 hover:bg-sunken"
                >
                  <ArrowDown className="size-3" /> Backward
                </button>
              </div>
            </div>

            {/* Reference Attachments */}
            <ReferenceAttachments
              element={first}
              onUpdateCustomData={(customData) => onUpdateSelected({ customData })}
            />
          </div>
        </ScrollArea>
      )}

      {/* AI Edit Tab */}
      {effectiveTab === "ai" && hasSelection && (
        <div className="space-y-2.5 p-3 text-[12px]">
          <div className="grid grid-cols-4 gap-1">
            {(["edit", "expand", "restyle", "explain"] as const).map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => setAiAction(act)}
                className={cn(
                  "h-7 rounded border text-[11px] font-medium capitalize",
                  aiAction === act
                    ? "border-brand bg-brand-soft text-brand-ink"
                    : "border-hairline text-muted-foreground hover:text-foreground",
                )}
              >
                {act}
              </button>
            ))}
          </div>
          <Textarea
            rows={3}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder={`Describe how to ${aiAction} the selected objects…`}
            className="resize-none text-[12px]"
          />
          {aiError && <div className="text-[11px] text-destructive">{aiError}</div>}
          {aiExplanation && (
            <div className="max-h-32 overflow-y-auto rounded border border-hairline bg-sunken/70 p-2 text-[11.5px] leading-relaxed">
              {aiExplanation}
            </div>
          )}
          <Button
            type="button"
            variant="brand"
            size="sm"
            className="w-full"
            disabled={aiBusy}
            onClick={() => void runContextualAi()}
          >
            {aiBusy ? <Loader2 className="size-3.5 animate-spin" /> : <Wand2 className="size-3.5" />}
            {aiBusy ? "Applying…" : `Apply ${aiAction}`}
          </Button>
        </div>
      )}

      {/* Layers Tab */}
      {effectiveTab === "layers" && (
        <ScrollArea className="flex-1">
          {visibleObjects.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12px] text-muted-foreground">No objects on canvas</div>
          ) : (
            <div className="flex flex-col divide-y divide-hairline/60">
              {visibleObjects.map((el) => {
                const isSel = selectedElements.some((s) => s.id === el.id);
                return (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() => onSelectElement(el.id)}
                    className={cn(
                      "flex items-center justify-between px-3 py-2 text-left text-[12px] transition-colors hover:bg-sunken/60",
                      isSel && "bg-brand-soft font-medium text-brand-ink hover:bg-brand-soft",
                    )}
                  >
                    <span className="truncate">{elementLabel(el)}</span>
                    <span className="ml-2 shrink-0 font-mono text-[10px] text-muted-foreground">{el.type}</span>
                  </button>
                );
              })}
            </div>
          )}
        </ScrollArea>
      )}
    </aside>
  );
}
