"use client";

import { useEffect, useState } from "react";
import { Clock, Plus, RotateCcw, X } from "lucide-react";
import type { SceneData } from "@sketchdoc/core/contracts";
import { createLocalSnapshot, listLocalSnapshots } from "@/local/persistence";
import type { LocalSnapshotRecord } from "@/local/db";
import { Button } from "@sketchdoc/ui/components/button";
import { ScrollArea } from "@sketchdoc/ui/components/scroll-area";
import { notify, notifyError } from "@/lib/notifications";

export interface VisualHistoryDrawerProps {
  open: boolean;
  drawingId: string;
  getCurrentScene: () => SceneData | null;
  onRestoreSnapshot: (sceneData: SceneData) => void;
  onClose: () => void;
}

function SnapshotMiniPreview({ sceneData }: { sceneData: SceneData }) {
  const els = (sceneData.elements as Array<{ id: string; x?: number; y?: number; width?: number; height?: number }>).slice(0, 60);
  if (els.length === 0) {
    return <div className="grid h-14 w-24 place-items-center rounded border border-border bg-muted/50 text-[10px] text-ink-4">Empty</div>;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const e of els) {
    const x = e.x ?? 0;
    const y = e.y ?? 0;
    const w = e.width ?? 20;
    const h = e.height ?? 20;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);
  }
  const vw = Math.max(maxX - minX + 40, 100);
  const vh = Math.max(maxY - minY + 40, 80);

  return (
    <svg viewBox={`${minX - 20} ${minY - 20} ${vw} ${vh}`} className="h-14 w-24 shrink-0 rounded border border-border bg-background">
      {els.map((e) => (
        <rect
          key={e.id}
          x={e.x ?? 0}
          y={e.y ?? 0}
          width={Math.max(e.width ?? 10, 8)}
          height={Math.max(e.height ?? 10, 8)}
          fill="var(--foreground)"
          fillOpacity={0.14}
          stroke="var(--foreground)"
          strokeOpacity={0.3}
          strokeWidth={Math.max(vw / 100, 1.5)}
        />
      ))}
    </svg>
  );
}

export function VisualHistoryDrawer({
  open,
  drawingId,
  getCurrentScene,
  onRestoreSnapshot,
  onClose,
}: VisualHistoryDrawerProps) {
  const [snapshots, setSnapshots] = useState<LocalSnapshotRecord[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void listLocalSnapshots(drawingId)
      .then((list) => {
        if (!cancelled) setSnapshots(list);
      })
      .catch((err) => {
        if (!cancelled) notifyError(err, "Couldn’t load visual history");
      });
    return () => {
      cancelled = true;
    };
  }, [open, drawingId]);

  if (!open) return null;

  const saveCheckpoint = async () => {
    const scene = getCurrentScene();
    if (!scene) return;
    try {
      await createLocalSnapshot(drawingId, scene, "Manual checkpoint");
      const fresh = await listLocalSnapshots(drawingId);
      setSnapshots(fresh);
      notify.success("Checkpoint saved");
    } catch (err) {
      notifyError(err, "Couldn’t save checkpoint");
    }
  };

  return (
    <aside
      aria-label="Visual History"
      className="pointer-events-auto absolute top-3 right-3 bottom-3 z-20 flex w-72 max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[20px] border border-border bg-panel shadow-lift select-none"
    >
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold">
          <Clock className="size-3.5 text-muted-foreground" />
          <span>Visual History</span>
        </div>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="xs" onClick={() => void saveCheckpoint()}>
            <Plus className="size-3" /> Checkpoint
          </Button>
          <button
            type="button"
            aria-label="Close history"
            onClick={onClose}
            className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </div>

      <ScrollArea className="flex-1">
        {snapshots.length === 0 ? (
          <div className="px-4 py-10 text-center text-[12px] text-muted-foreground">
            No checkpoints yet. Save a checkpoint to capture the current state.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {snapshots.map((snap) => (
              <div key={snap.id ?? snap.createdAt} className="flex items-center gap-2.5 p-3 hover:bg-muted/40">
                <SnapshotMiniPreview sceneData={snap.sceneData} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-medium text-foreground">{snap.label}</div>
                  <div className="type-meta text-muted-foreground">
                    {new Date(snap.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} ·{" "}
                    {snap.sceneData.elements.length} objs
                  </div>
                  <button
                    type="button"
                    onClick={() => onRestoreSnapshot(snap.sceneData)}
                    className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-accent-hover hover:underline"
                  >
                    <RotateCcw className="size-3" /> Restore
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </ScrollArea>
    </aside>
  );
}
