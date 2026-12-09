"use client";

import { useState } from "react";
import Link from "next/link";
import { MoreHorizontal, Star } from "lucide-react";
import { ContextMenu, ContextMenuTrigger } from "@sketchdoc/ui/components/context-menu";
import { DropdownMenu, DropdownMenuTrigger } from "@sketchdoc/ui/components/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@sketchdoc/ui/components/tooltip";
import { cn } from "@sketchdoc/ui/lib/utils";
import { useWorkspace } from "../store";
import { useIsRenaming, useUi, type ItemRef, type Surface } from "../ui-store";
import { drawingHref, useWorkspaceActions } from "../actions";
import { dragSourceProps } from "../dnd";
import { InlineRename } from "./InlineRename";
import { ItemContextMenuContent, ItemDropdownContent, useItemKeyboard } from "./ItemMenu";
import { FolderGlyph, absoluteTime, relativeTime } from "./primitives";
import { StatusChip } from "@sketchdoc/ui/components/status-chip";
import { useLabels } from "@sketchdoc/ui/labels";

/** Rendered preview of a drawing, or a quiet "blank sheet" when there is none yet. */
export function Thumbnail({ url, className, padded = true }: { url: string | null; className?: string; padded?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImg = Boolean(url) && failedUrl !== url;
  return (
    <div className={cn("paper-dots relative overflow-hidden", className)}>
      {showImg && url ? (
        // eslint-disable-next-line @next/next/no-img-element -- versioned API image, no optimisation needed
        <img
          src={url}
          alt=""
          draggable={false}
          loading="lazy"
          onError={() => setFailedUrl(url)}
          className={cn(
            "absolute inset-0 size-full object-contain transition-transform duration-300 ease-out group-hover/card:scale-[1.015]",
            padded && "p-4",
            // Thumbnails are rendered light; invert them in dark mode.
            "dark:[filter:invert(91%)_hue-rotate(180deg)]",
          )}
        />
      ) : (
        <div className="absolute inset-0 grid place-items-center">
          <span className="rounded-full bg-panel px-2.5 py-0.5 font-mono text-[11px] text-ink-3 ring-1 ring-border">blank canvas</span>
        </div>
      )}
    </div>
  );
}

export function MoreButton({ item, surface, className }: { item: ItemRef; surface: Surface; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More actions"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-md text-muted-foreground opacity-0 outline-none transition-[opacity,background-color]",
            "group-hover/card:opacity-100 hover:bg-hover hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
            "data-[state=open]:bg-hover data-[state=open]:opacity-100 max-md:opacity-100",
            className,
          )}
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <ItemDropdownContent item={item} surface={surface} />
    </DropdownMenu>
  );
}

function FavoriteToggle({ id, isFavorite, className }: { id: string; isFavorite: boolean; className?: string }) {
  const actions = useWorkspaceActions();
  return (
    <button
      type="button"
      aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
      aria-pressed={isFavorite}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void actions.toggleFavorite(id);
      }}
      className={cn(
        "grid size-7 place-items-center rounded-md outline-none transition-all focus-visible:ring-2 focus-visible:ring-ring",
        isFavorite
          ? "text-warning opacity-100"
          : "text-ink-4 opacity-0 group-hover/card:opacity-100 hover:text-foreground focus-visible:opacity-100 max-md:opacity-100",
        className,
      )}
    >
      <Star className={cn("size-3.5 transition-transform active:scale-125", isFavorite && "fill-current")} />
    </button>
  );
}

function Location({ folderId }: { folderId: string | null }) {
  const folder = useWorkspace((s) => (folderId ? s.folders[folderId] : undefined));
  if (!folder) return <span className="truncate">Workspace</span>;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <FolderGlyph color={folder.color} icon={folder.icon} size="xs" />
      <span className="truncate">{folder.name}</span>
    </span>
  );
}

/** A drawing as a document card: thumbnail, title, where it lives and when it changed. */
export function DrawingCard({ id, showLocation = false, surface = "grid" }: { id: string; showLocation?: boolean; surface?: Surface }) {
  const drawing = useWorkspace((s) => s.drawings[id]);
  const renaming = useIsRenaming(id, surface);
  const setRenaming = useUi((s) => s.setRenaming);
  const actions = useWorkspaceActions();
  const item = { kind: "drawing", id } as const;
  const onKey = useItemKeyboard(item, surface);
  if (!drawing) return null;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          href={drawingHref(id)}
          onKeyDown={onKey}
          {...dragSourceProps(item)}
          draggable={!renaming}
          className={cn(
            "group/card relative flex flex-col overflow-hidden rounded-[18px] border border-border bg-panel shadow-card",
            "transition-[box-shadow,transform] duration-150 ease-out hover:-translate-y-px hover:shadow-lift",
          )}
        >
          <Thumbnail url={drawing.thumbnailUrl} className="aspect-[16/10] border-b border-border" />
          <FavoriteToggle id={id} isFavorite={drawing.isFavorite} className="absolute top-2 right-2 bg-panel/90 shadow-card ring-1 ring-border" />
          <div className="flex items-start gap-1 px-3 pt-2.5 pb-3">
            <div className="min-w-0 flex-1">
              {renaming ? (
                <InlineRename
                  value={drawing.title}
                  onCommit={(v) => {
                    setRenaming(null);
                    void actions.rename("drawing", id, v);
                  }}
                  onCancel={() => setRenaming(null)}
                />
              ) : (
                <div className="truncate text-[13.5px] leading-6 font-medium">{drawing.title}</div>
              )}
              <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
                {showLocation && (
                  <>
                    <Location folderId={drawing.folderId} />
                    <span aria-hidden className="text-ink-4">·</span>
                  </>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="shrink-0">Edited {relativeTime(drawing.updatedAt)}</span>
                  </TooltipTrigger>
                  <TooltipContent>{absoluteTime(drawing.updatedAt)}</TooltipContent>
                </Tooltip>
              </div>
            </div>
            <MoreButton item={item} surface={surface} className="-mr-1" />
          </div>
        </Link>
      </ContextMenuTrigger>
      <ItemContextMenuContent item={item} surface={surface} />
    </ContextMenu>
  );
}

/** Mini canvas (dot grid + the real thumbnail, or placeholder cards) beside a mini doc. */
function BoardThumb({ url }: { url: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImg = Boolean(url) && failedUrl !== url;
  return (
    <div className="flex aspect-[16/10] overflow-hidden rounded-[14px] border border-border bg-panel">
      <div className="dot-grid relative flex-[0_0_62%] overflow-hidden border-r border-border [background-size:12px_12px]">
        {showImg && url ? (
          // eslint-disable-next-line @next/next/no-img-element -- versioned API image, no optimisation needed
          <img
            src={url}
            alt=""
            draggable={false}
            loading="lazy"
            onError={() => setFailedUrl(url)}
            className="absolute inset-0 size-full object-contain p-3 transition-transform duration-200 ease-out group-hover/card:scale-[1.02] dark:[filter:invert(91%)_hue-rotate(180deg)]"
          />
        ) : (
          <div aria-hidden className="absolute inset-0">
            <span className="absolute top-[18%] left-[12%] h-[18%] w-[30%] rounded-[5px] border border-border bg-panel shadow-card" />
            <span className="hatch absolute top-[18%] left-[54%] h-[18%] w-[32%] rounded-[5px]" />
            <span className="absolute top-[58%] left-[30%] h-[18%] w-[34%] rounded-[5px] border border-border bg-panel shadow-card" />
          </div>
        )}
      </div>
      <div aria-hidden className="flex flex-1 flex-col gap-1.5 bg-panel p-3">
        <span className="h-1.5 w-3/4 rounded-full bg-border-strong" />
        <span className="mt-1 h-1 w-full rounded-full bg-muted" />
        <span className="h-1 w-5/6 rounded-full bg-muted" />
        <span className="h-1 w-full rounded-full bg-muted" />
        <span className="mt-1 h-1 w-2/3 rounded-full bg-accent-soft" />
        <span className="h-1 w-4/5 rounded-full bg-muted" />
      </div>
    </div>
  );
}

/** Dashboard card: mini canvas + mini doc, title, spec status and recency. */
export function BoardCard({ id, surface = "recent" }: { id: string; surface?: Surface }) {
  const drawing = useWorkspace((s) => s.drawings[id]);
  const renaming = useIsRenaming(id, surface);
  const setRenaming = useUi((s) => s.setRenaming);
  const actions = useWorkspaceActions();
  const item = { kind: "drawing", id } as const;
  const onKey = useItemKeyboard(item, surface);
  const labels = useLabels();
  if (!drawing) return null;
  const hasSpec = Boolean(drawing.thumbnailUrl);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          href={drawingHref(id)}
          onKeyDown={onKey}
          {...dragSourceProps(item)}
          draggable={!renaming}
          className="group/card relative flex flex-col gap-3 rounded-[20px] border border-border bg-panel p-2.5 shadow-card transition-[transform,box-shadow] duration-150 ease-out hover:-translate-y-px hover:shadow-lift"
        >
          <BoardThumb url={drawing.thumbnailUrl} />
          <div className="flex items-start gap-1 px-1.5 pb-1">
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                {renaming ? (
                  <InlineRename
                    value={drawing.title}
                    onCommit={(v) => {
                      setRenaming(null);
                      void actions.rename("drawing", id, v);
                    }}
                    onCancel={() => setRenaming(null)}
                  />
                ) : (
                  <span className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">{drawing.title}</span>
                )}
                <StatusChip tone={hasSpec ? "synced" : "none"} className="h-5 px-2 text-[10.5px]">
                  {hasSpec ? "synced" : labels.t("status.docNone")}
                </StatusChip>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="mt-1 font-mono text-[11.5px] text-ink-3">
                    {hasSpec ? labels.t("card.withDoc") : "Board"} · {relativeTime(drawing.updatedAt)}
                  </div>
                </TooltipTrigger>
                <TooltipContent>{absoluteTime(drawing.updatedAt)}</TooltipContent>
              </Tooltip>
            </div>
            <MoreButton item={item} surface={surface} className="-mr-1 rounded-full" />
          </div>
        </Link>
      </ContextMenuTrigger>
      <ItemContextMenuContent item={item} surface={surface} />
    </ContextMenu>
  );
}

/** Dense list variant of a drawing (folder pages in list view). */
export function DrawingRow({ id, showLocation = false }: { id: string; showLocation?: boolean }) {
  const surface: Surface = "grid";
  const drawing = useWorkspace((s) => s.drawings[id]);
  const renaming = useIsRenaming(id, surface);
  const setRenaming = useUi((s) => s.setRenaming);
  const actions = useWorkspaceActions();
  const item = { kind: "drawing", id } as const;
  const onKey = useItemKeyboard(item, surface);
  if (!drawing) return null;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          href={drawingHref(id)}
          onKeyDown={onKey}
          {...dragSourceProps(item)}
          draggable={!renaming}
          className="group/card flex items-center gap-3 rounded-md px-2 py-1.5 outline-none transition-colors hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Thumbnail url={drawing.thumbnailUrl} padded={false} className="h-9 w-14 shrink-0 rounded-[5px] ring-1 ring-border [&_span]:hidden" />
          <div className="min-w-0 flex-1">
            {renaming ? (
              <InlineRename
                value={drawing.title}
                onCommit={(v) => {
                  setRenaming(null);
                  void actions.rename("drawing", id, v);
                }}
                onCancel={() => setRenaming(null)}
              />
            ) : (
              <div className="truncate text-[13.5px] font-medium">{drawing.title}</div>
            )}
          </div>
          {showLocation && (
            <div className="hidden w-44 min-w-0 text-[12.5px] text-muted-foreground lg:block">
              <Location folderId={drawing.folderId} />
            </div>
          )}
          <div className="hidden w-32 shrink-0 text-right text-[12.5px] text-muted-foreground sm:block">{relativeTime(drawing.updatedAt)}</div>
          <FavoriteToggle id={id} isFavorite={drawing.isFavorite} />
          <MoreButton item={item} surface={surface} />
        </Link>
      </ContextMenuTrigger>
      <ItemContextMenuContent item={item} surface={surface} />
    </ContextMenu>
  );
}

export const drawingGrid = "grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4";
