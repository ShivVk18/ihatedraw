"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRightLeft,
  Copy,
  FilePlus2,
  FolderPlus,
  Import,
  PenLine,
  RotateCcw,
  TextCursorInput,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@outpost/ui/components/button";
import { api } from "@/lib/api-client";
import type { ActivityDTO, ActivityTypeDTO } from "@outpost/core/contracts";
import { cn } from "@outpost/ui/lib/utils";
import { useWorkspace } from "../store";
import { drawingHref, folderHref } from "../actions";
import { drawingGrid } from "./DrawingCard";
import { EmptyState, EmptyArt, absoluteTime, relativeTime } from "./primitives";

/* --------------------------------------------------------------- Activity */

const ACTIVITY: Record<ActivityTypeDTO, { verb: string; icon: LucideIcon }> = {
  FOLDER_CREATED: { verb: "Created folder", icon: FolderPlus },
  FOLDER_RENAMED: { verb: "Renamed folder to", icon: TextCursorInput },
  FOLDER_MOVED: { verb: "Moved folder", icon: ArrowRightLeft },
  FOLDER_DELETED: { verb: "Permanently deleted folder", icon: Trash2 },
  FOLDER_TRASHED: { verb: "Moved to trash:", icon: Trash2 },
  FOLDER_RESTORED: { verb: "Restored folder", icon: RotateCcw },
  DRAWING_CREATED: { verb: "Created", icon: FilePlus2 },
  DRAWING_RENAMED: { verb: "Renamed to", icon: TextCursorInput },
  DRAWING_MOVED: { verb: "Moved", icon: ArrowRightLeft },
  DRAWING_DUPLICATED: { verb: "Duplicated as", icon: Copy },
  DRAWING_DELETED: { verb: "Permanently deleted", icon: Trash2 },
  DRAWING_TRASHED: { verb: "Moved to trash:", icon: Trash2 },
  DRAWING_RESTORED: { verb: "Restored", icon: RotateCcw },
  DRAWING_IMPORTED: { verb: "Imported", icon: Import },
  DRAWING_EDITED: { verb: "Edited", icon: PenLine },
};

export function ActivityFeed({ limit = 10 }: { limit?: number }) {
  const tick = useWorkspace((s) => s.activityTick);
  const folders = useWorkspace((s) => s.folders);
  const drawings = useWorkspace((s) => s.drawings);
  const [items, setItems] = useState<ActivityDTO[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Activity is written server-side after the mutation responds; a short
    // delay avoids refetching just before it lands.
    const t = setTimeout(() => {
      api
        .activity(limit)
        .then((rows) => !cancelled && (setItems(rows), setFailed(false)))
        .catch(() => !cancelled && setFailed(true));
    }, tick === 0 ? 0 : 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [tick, limit]);

  if (failed) return <p className="text-[13px] text-muted-foreground">Couldn’t load recent activity.</p>;
  if (!items)
    return (
      <div className="space-y-3" aria-hidden>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="size-6 animate-pulse rounded-full bg-sunken" />
            <div className="h-3 flex-1 animate-pulse rounded bg-sunken" />
          </div>
        ))}
      </div>
    );
  if (items.length === 0) return <p className="text-[13px] text-muted-foreground">Nothing has happened yet.</p>;

  return (
    <ol className="relative">
      <span aria-hidden className="absolute top-3 bottom-3 left-[11px] w-px bg-hairline" />
      {items.map((a) => {
        const isFolder = a.type.startsWith("FOLDER");
        const live = isFolder ? Boolean(folders[a.targetId]) : Boolean(drawings[a.targetId]);
        const { verb, icon: Icon } = ACTIVITY[a.type];
        return (
          <li key={a.id} className="relative flex items-start gap-3 py-1.5 text-[13px]">
            <span className="relative z-10 grid size-6 shrink-0 place-items-center rounded-full bg-surface text-muted-foreground ring-1 ring-hairline">
              <Icon className="size-3" />
            </span>
            <span className="min-w-0 flex-1 pt-0.5 leading-5">
              <span className="text-muted-foreground">{verb} </span>
              {live ? (
                <Link href={isFolder ? folderHref(a.targetId) : drawingHref(a.targetId)} className="font-medium hover:underline hover:underline-offset-2">
                  {a.targetName}
                </Link>
              ) : (
                <span className="font-medium">{a.targetName}</span>
              )}
            </span>
            <time dateTime={a.createdAt} title={absoluteTime(a.createdAt)} className="shrink-0 pt-0.5 text-[12px] text-faint tabular-nums">
              {relativeTime(a.createdAt)}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------- Skeletons */

export function CardSkeleton({ kind = "drawing" }: { kind?: "drawing" | "folder" }) {
  return (
    <div className="overflow-hidden rounded-lg bg-surface ring-1 ring-hairline" aria-hidden>
      <div className={cn("animate-pulse bg-sunken", kind === "drawing" ? "aspect-[16/10]" : "h-[112px]")} />
      <div className="space-y-2 p-3">
        <div className="h-3.5 w-2/3 animate-pulse rounded bg-sunken" />
        <div className="h-3 w-1/3 animate-pulse rounded bg-sunken" />
      </div>
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pt-10 sm:px-8" aria-busy aria-label="Loading">
      <div className="mb-3 h-3 w-24 animate-pulse rounded bg-sunken" />
      <div className="mb-12 h-7 w-72 animate-pulse rounded bg-sunken" />
      <div className="mb-3 h-3.5 w-32 animate-pulse rounded bg-sunken" />
      <div className={drawingGrid}>
        {Array.from({ length: 4 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

/** Shows a skeleton until the workspace snapshot has loaded, or an error with retry. */
export function LoadGate({ children }: { children: ReactNode }) {
  const loadState = useWorkspace((s) => s.loadState);
  const loadError = useWorkspace((s) => s.loadError);
  const load = useWorkspace((s) => s.load);
  if (loadState === "error") {
    return (
      <div className="mx-auto w-full max-w-xl px-6 pt-20">
        <EmptyState art={<EmptyArt kind="search" />} title="Couldn’t load your workspace" description={loadError ?? undefined}>
          <Button size="sm" onClick={() => void load()}>
            Try again
          </Button>
        </EmptyState>
      </div>
    );
  }
  if (loadState !== "ready") return <PageSkeleton />;
  return <>{children}</>;
}
