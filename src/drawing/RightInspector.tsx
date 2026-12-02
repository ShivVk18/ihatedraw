"use client";

import { useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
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

export type InspectorTab = "style" | "ai" | "layers";

const STROKE_SWATCHES = [
  "#1f1d1a",
  "#6e685f",
  "#c4532d",
  "#c28a1e",
  "#3f7d4e",
  "#2f8a86",
  "#5d7189",
  "#94566f",
];

const FILL_SWATCHES = [
  "transparent",
  "#ffffff",
  "#f0ede8",
  "#f7e6de",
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

export function RightInspector({
  selectedElements,
  allElements,
  layersOpen,
  activeTab,
  onTabChange,
  onCloseLayers,
  onUpdateSelected,
  onReorderSelected,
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
      className="pointer-events-auto absolute top-3 right-3 z-10 flex max-h-[calc(100vh-8rem)] w-[256px] flex-col overflow-hidden rounded-xl border border-hairline bg-surface shadow-card"
    >
      {/* Header / Contextual Tabs */}
      <div className="flex items-center justify-between border-b border-hairline px-2 py-1.5">
        <div className="flex items-center gap-0.5">
          {hasSelection && (
            <>
              <button
                type="button"
                onClick={() => onTabChange("style")}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors",
                  effectiveTab === "style"
                    ? "bg-sunken text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <SlidersHorizontal className="size-3" />
                Style
              </button>
              <button
                type="button"
                onClick={() => onTabChange("ai")}
                className={cn(
                  "flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors",
                  effectiveTab === "ai"
                    ? "bg-brand-soft text-brand-ink"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Wand2 className="size-3" />
                AI
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onTabChange("layers")}
            className={cn(
              "flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors",
              effectiveTab === "layers"
                ? "bg-sunken text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Layers className="size-3" />
            Layers
          </button>
        </div>

        {!hasSelection && layersOpen && (
          <button
            type="button"
            aria-label="Close layers"
            onClick={onCloseLayers}
            className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-sunken hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {/* Style Tab */}
      {effectiveTab === "style" && first && (
        <ScrollArea className="max-h-[calc(100vh-11rem)]">
          <div className="space-y-3.5 p-3 text-[12px]">
            {/* Stroke / Text Color */}
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                {hasText && !hasStrokeShape ? "Text color" : "Stroke"}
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
                      "size-5 rounded-md border border-hairline transition-transform hover:scale-105",
                      first.strokeColor === color && "ring-2 ring-brand ring-offset-1 ring-offset-surface",
                    )}
                  />
                ))}
              </div>
            </div>

            {/* Fill Color (closed shapes only) */}
            {hasClosedShape && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Fill</div>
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
                        "size-5 rounded-md border border-hairline transition-transform hover:scale-105",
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
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Width</div>
                  <div className="grid grid-cols-3 gap-1">
                    {[1, 2, 4].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => onUpdateSelected({ strokeWidth: w })}
                        className={cn(
                          "h-7 rounded-md border text-[11px] font-medium",
                          first.strokeWidth === w
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline bg-surface text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Style</div>
                  <div className="grid grid-cols-3 gap-1">
                    {(["solid", "dashed", "dotted"] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => onUpdateSelected({ strokeStyle: st })}
                        className={cn(
                          "h-7 rounded-md border text-[10.5px] capitalize",
                          first.strokeStyle === st
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline bg-surface text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {st === "solid" ? "—" : st === "dashed" ? "--" : "··"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Corner Radius */}
            {hasRoundable && (
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Corners</div>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => onUpdateSelected({ roundness: null })}
                    className={cn(
                      "h-7 rounded-md border text-[11.5px]",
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
                      "h-7 rounded-md border text-[11.5px]",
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

            {/* Text Properties */}
            {hasText && "fontSize" in first && (
              <div className="space-y-2.5">
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Font size</div>
                  <div className="grid grid-cols-4 gap-1">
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
                          "h-7 rounded-md border text-[11px] font-medium",
                          first.fontSize === opt.size
                            ? "border-brand bg-brand-soft text-brand-ink"
                            : "border-hairline text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                {"textAlign" in first && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Alignment</div>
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
                              "grid h-7 place-items-center rounded-md border",
                              first.textAlign === al.id
                                ? "border-brand bg-brand-soft text-brand-ink"
                                : "border-hairline text-muted-foreground hover:text-foreground",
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

            {/* Opacity */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                <span>Opacity</span>
                <span className="tabular-nums">{first.opacity}%</span>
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
              <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Order</div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => onReorderSelected("forward")}
                  className="flex h-7 items-center justify-center gap-1 rounded-md border border-hairline text-[11.5px] text-foreground/80 hover:bg-sunken"
                >
                  <ArrowUp className="size-3" /> Forward
                </button>
                <button
                  type="button"
                  onClick={() => onReorderSelected("backward")}
                  className="flex h-7 items-center justify-center gap-1 rounded-md border border-hairline text-[11.5px] text-foreground/80 hover:bg-sunken"
                >
                  <ArrowDown className="size-3" /> Backward
                </button>
              </div>
            </div>
          </div>
        </ScrollArea>
      )}

      {/* AI Edit Tab (contextual to selection) */}
      {effectiveTab === "ai" && hasSelection && (
        <div className="space-y-2.5 p-3 text-[12px]">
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
            <div className="max-h-32 overflow-y-auto rounded-md border border-hairline bg-sunken/70 p-2 text-[11.5px] leading-relaxed">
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
        <ScrollArea className="max-h-[calc(100vh-11rem)]">
          {visibleObjects.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12px] text-muted-foreground">No objects on canvas</div>
          ) : (
            <div className="flex flex-col gap-0.5 p-1.5">
              {visibleObjects.map((el) => {
                const isSel = selectedElements.some((s) => s.id === el.id);
                return (
                  <button
                    key={el.id}
                    type="button"
                    onClick={() => onSelectElement(el.id)}
                    className={cn(
                      "flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[12px] transition-colors hover:bg-sunken",
                      isSel && "bg-brand-soft font-medium text-brand-ink hover:bg-brand-soft",
                    )}
                  >
                    <span className="truncate">{elementLabel(el)}</span>
                    <span className="ml-2 shrink-0 text-[10.5px] text-muted-foreground">{el.type}</span>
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
