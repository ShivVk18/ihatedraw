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
  Layers,
  Loader2,
  Minus,
  Plus,
  SlidersHorizontal,
  Square,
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
import { classifyPromptIntent } from "@/ai/commands/local-parser";
import { ReferenceAttachments } from "./ReferenceAttachments";

export type InspectorTab = "properties" | "layers" | "ai";

const STROKE_PRESETS = ["#2B2A28", "#77756F", "#C94832", "#B5771C", "#3B7A4B", "#2F8A86", "#5D7189"];
const FILL_PRESETS = ["transparent", "#FFFFFF", "#F8F6F2", "#FCE8E1", "#FEF3C7", "#E3F1E8", "#E6EEF5"];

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
  onExecuteCommandPrompt?: (prompt: string) => Promise<boolean>;
  readOnly?: boolean;
}

function elementLabel(el: ExcalidrawElement): string {
  if (el.type === "text" && "text" in el && typeof el.text === "string" && el.text.trim()) {
    return el.text.trim().slice(0, 26);
  }
  return el.type.charAt(0).toUpperCase() + el.type.slice(1);
}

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
  allElements,
  layersOpen,
  activeTab,
  onTabChange,
  onCloseLayers,
  onUpdateSelected,
  onReorderSelected,
  onAlignSelected,
  onSelectElement,
  onApplyAiElements,
  onExecuteCommandPrompt,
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

  const effectiveTab: InspectorTab = !hasSelection ? "layers" : activeTab;

  const first = selectedElements[0];
  const types = new Set(selectedElements.map((e) => e.type));
  const hasClosedShape = types.has("rectangle") || types.has("ellipse") || types.has("diamond");
  const hasStrokeShape =
    hasClosedShape || types.has("arrow") || types.has("line") || types.has("freedraw");
  const hasRoundable = types.has("rectangle") || types.has("diamond");
  const hasText = types.has("text");
  const hasImage = types.has("image");
  const hasConnector = types.has("arrow") || types.has("line");

  const visibleObjects = allElements.filter((el) => !el.isDeleted).slice().reverse();

  const runContextualAi = async () => {
    if (!hasSelection) return;
    const trimmedPrompt = aiPrompt.trim();
    if (trimmedPrompt && (aiAction === "edit" || aiAction === "restyle" || classifyPromptIntent(trimmedPrompt) === "EDIT_COMMAND")) {
      if (onExecuteCommandPrompt) {
        setAiBusy(true);
        setAiError(null);
        try {
          const handled = await onExecuteCommandPrompt(trimmedPrompt);
          if (handled) {
            setAiPrompt("");
            return;
          }
        } finally {
          setAiBusy(false);
        }
      }
      if (classifyPromptIntent(trimmedPrompt) === "EDIT_COMMAND") {
        setAiError(
          "Could not resolve that edit command on the canvas. Specify the exact node name; existing diagram was not modified.",
        );
        return;
      }
    }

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
      className="pointer-events-auto absolute top-3 right-3 z-10 flex max-h-[calc(100vh-10rem)] w-[272px] flex-col overflow-hidden rounded-xl border border-hairline bg-surface shadow-card select-none"
    >
      {/* Tabs */}
      <div className="flex items-center justify-between border-b border-hairline px-2 pt-1.5">
        <div className="flex flex-1 items-center gap-1">
          {hasSelection && (
            <button
              type="button"
              onClick={() => onTabChange("properties")}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 border-b-2 pb-2 text-[12px] font-medium transition-colors",
                effectiveTab === "properties"
                  ? "border-brand text-brand-ink"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <SlidersHorizontal className="size-3.5" />
              Properties
            </button>
          )}
          <button
            type="button"
            onClick={() => onTabChange("layers")}
            className={cn(
              "flex flex-1 items-center justify-center gap-1.5 border-b-2 pb-2 text-[12px] font-medium transition-colors",
              effectiveTab === "layers"
                ? "border-brand text-brand-ink"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Layers className="size-3.5" />
            Layers
          </button>
          {hasSelection && (
            <button
              type="button"
              onClick={() => onTabChange("ai")}
              className={cn(
                "flex flex-1 items-center justify-center gap-1.5 border-b-2 pb-2 text-[12px] font-medium transition-colors",
                effectiveTab === "ai"
                  ? "border-brand text-brand-ink"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Wand2 className="size-3.5" />
              AI
            </button>
          )}
        </div>

        {!hasSelection && layersOpen && (
          <button
            type="button"
            aria-label="Close inspector"
            onClick={onCloseLayers}
            className="mb-1.5 grid size-6 place-items-center rounded text-muted-foreground hover:bg-sunken hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {/* Properties Tab */}
      {effectiveTab === "properties" && hasSelection && first && (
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
                <div className="flex items-center justify-end gap-1">
                  {FILL_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Fill preset ${c}`}
                      onClick={() => onUpdateSelected({ backgroundColor: c, fillStyle: "solid" })}
                      style={{ backgroundColor: c === "transparent" ? "transparent" : c }}
                      className={cn(
                        "size-4 rounded border border-hairline",
                        first.backgroundColor === c && "ring-1 ring-brand ring-offset-1",
                      )}
                    />
                  ))}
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
                <div className="flex items-center justify-end gap-1">
                  {STROKE_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Stroke preset ${c}`}
                      onClick={() => onUpdateSelected({ strokeColor: c })}
                      style={{ backgroundColor: c }}
                      className={cn(
                        "size-4 rounded border border-hairline",
                        first.strokeColor.toLowerCase() === c.toLowerCase() && "ring-1 ring-brand ring-offset-1",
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
                    <span className="type-meta px-2 text-foreground">{Math.round(first.fontSize)} px</span>
                    <button
                      type="button"
                      aria-label="Decrease font size"
                      onClick={() => onUpdateSelected({ fontSize: Math.max(10, first.fontSize - 2) })}
                      className="grid size-7 place-items-center border-l border-hairline text-muted-foreground hover:text-foreground"
                    >
                      <Minus className="size-3" />
                    </button>
                    <button
                      type="button"
                      aria-label="Increase font size"
                      onClick={() => onUpdateSelected({ fontSize: Math.min(64, first.fontSize + 2) })}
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

      {/* AI Tab */}
      {effectiveTab === "ai" && hasSelection && (
        <div className="space-y-2.5 p-3.5 text-[12px]">
          <div className="grid grid-cols-4 gap-1">
            {(["edit", "expand", "restyle", "explain"] as const).map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => setAiAction(act)}
                className={cn(
                  "h-7 rounded-md border text-[11px] font-medium capitalize",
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
            <div className="max-h-32 overflow-y-auto rounded-md border border-hairline bg-background p-2 text-[11.5px] leading-relaxed">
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
            <div className="divide-y divide-hairline/60">
              {visibleObjects.map((el) => {
                const isSel = selectedElements.some((s) => s.id === el.id);
                return (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() => onSelectElement(el.id)}
                    className={cn(
                      "flex w-full items-center justify-between px-3 py-2 text-left text-[12px] transition-colors hover:bg-sunken/60",
                      isSel && "bg-brand-soft font-medium text-brand-ink hover:bg-brand-soft",
                    )}
                  >
                    <span className="truncate">{elementLabel(el)}</span>
                    <span className="type-meta ml-2 shrink-0 text-muted-foreground">{el.type}</span>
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
