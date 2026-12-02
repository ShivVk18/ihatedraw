"use client";

import { Layers, X } from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export interface LayersPanelProps {
  open: boolean;
  elements: readonly ExcalidrawElement[];
  selectedIds: Record<string, boolean>;
  onSelectElement: (id: string) => void;
  onClose: () => void;
}

function elementLabel(el: ExcalidrawElement): string {
  if (el.type === "text" && "text" in el && typeof el.text === "string" && el.text.trim()) {
    return el.text.trim().slice(0, 28);
  }
  return el.type.charAt(0).toUpperCase() + el.type.slice(1);
}

export function LayersPanel({ open, elements, selectedIds, onSelectElement, onClose }: LayersPanelProps) {
  if (!open) return null;

  const visible = elements.filter((el) => !el.isDeleted).slice().reverse();

  return (
    <aside
      aria-label="Layers"
      className="pointer-events-auto absolute top-3 left-16 z-10 flex max-h-[60vh] w-56 flex-col overflow-hidden rounded-xl border border-hairline bg-surface/95 shadow-lift backdrop-blur-xs"
    >
      <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
        <div className="flex items-center gap-1.5 text-[12px] font-medium">
          <Layers className="size-3.5 text-muted-foreground" />
          <span>Objects</span>
          <span className="text-muted-foreground">({visible.length})</span>
        </div>
        <button
          type="button"
          aria-label="Close layers"
          onClick={onClose}
          className="grid size-6 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <ScrollArea className="max-h-[50vh]">
        {visible.length === 0 ? (
          <div className="px-3 py-6 text-center text-[12px] text-muted-foreground">No objects on canvas yet</div>
        ) : (
          <div className="flex flex-col gap-0.5 p-1.5">
            {visible.map((el) => {
              const selected = Boolean(selectedIds[el.id]);
              return (
                <button
                  key={el.id}
                  type="button"
                  onClick={() => onSelectElement(el.id)}
                  className={cn(
                    "flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[12px] transition-colors hover:bg-accent",
                    selected && "bg-brand-soft font-medium text-brand-ink hover:bg-brand-soft",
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
    </aside>
  );
}
