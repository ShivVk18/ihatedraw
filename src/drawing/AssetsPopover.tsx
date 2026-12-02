"use client";

import { Database, Diamond, Frame, Square, StickyNote, X } from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { compileStructuredDiagram } from "@/ai/compiler";
import type { LayoutDiagramInput } from "@/ai/schema";

interface AssetTemplate {
  id: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  diagram: LayoutDiagramInput;
}

const ASSET_TEMPLATES: AssetTemplate[] = [
  {
    id: "process",
    label: "Process Node",
    description: "Labeled action block",
    icon: Square,
    diagram: {
      nodes: [{ id: "n1", label: "Process Step", shape: "rectangle", backgroundColor: "#ffffff" }],
      edges: [],
    },
  },
  {
    id: "decision",
    label: "Decision Gate",
    description: "Branching condition",
    icon: Diamond,
    diagram: {
      nodes: [{ id: "d1", label: "Condition?", shape: "diamond", backgroundColor: "#fae9e4" }],
      edges: [],
    },
  },
  {
    id: "note",
    label: "Studio Note",
    description: "Warm callout card",
    icon: StickyNote,
    diagram: {
      nodes: [{ id: "s1", label: "Key insight or note", shape: "rectangle", width: 200, height: 120, backgroundColor: "#fef3c7" }],
      edges: [],
    },
  },
  {
    id: "datastore",
    label: "Service Pair",
    description: "API + Store connected",
    icon: Database,
    diagram: {
      nodes: [
        { id: "api", label: "Service", shape: "rectangle", backgroundColor: "#e6eef5" },
        { id: "db", label: "Database", shape: "ellipse", backgroundColor: "#e3f1e8" },
      ],
      edges: [{ from: "api", to: "db", label: "reads" }],
    },
  },
  {
    id: "slide-frame",
    label: "Slide Frame (16:9)",
    description: "Presentation container",
    icon: Frame,
    diagram: {
      nodes: [
        { id: "f1", label: "Slide Title", shape: "rectangle", width: 640, height: 360, backgroundColor: "#ffffff" },
      ],
      edges: [],
    },
  },
];

export interface AssetsPopoverProps {
  open: boolean;
  onInsertElements: (elements: ExcalidrawElement[]) => void;
  onClose: () => void;
}

export function AssetsPopover({ open, onInsertElements, onClose }: AssetsPopoverProps) {
  if (!open) return null;

  return (
    <aside
      aria-label="Studio Assets"
      className="pointer-events-auto absolute bottom-3 left-3 z-20 w-60 border border-hairline bg-surface shadow-lift"
    >
      <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
        <span className="text-[11.5px] font-semibold tracking-wide text-foreground uppercase">Assets</span>
        <button
          type="button"
          aria-label="Close assets"
          onClick={onClose}
          className="grid size-5 place-items-center text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <div className="divide-y divide-hairline">
        {ASSET_TEMPLATES.map((tpl) => {
          const Icon = tpl.icon;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                const compiled = compileStructuredDiagram(tpl.diagram, "diagram");
                onInsertElements(compiled.allElements);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-sunken/70"
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-foreground">{tpl.label}</div>
                <div className="truncate text-[10.5px] text-muted-foreground">{tpl.description}</div>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
