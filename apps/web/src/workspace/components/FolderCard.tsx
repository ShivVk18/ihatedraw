"use client";

import Link from "next/link";
import { Pin } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { ContextMenu, ContextMenuTrigger } from "@outpost/ui/components/context-menu";
import { cn } from "@outpost/ui/lib/utils";
import { useWorkspace } from "../store";
import { useIsRenaming, useUi, type Surface } from "../ui-store";
import { countLabel, folderSummary } from "../tree";
import { folderHref, useWorkspaceActions } from "../actions";
import { dragSourceProps, useDropTarget } from "../dnd";
import { InlineRename } from "./InlineRename";
import { ItemContextMenuContent, useItemKeyboard } from "./ItemMenu";
import { MoreButton } from "./DrawingCard";
import { FolderGlyph, relativeTime, toneStyle } from "./primitives";

/** Fanned stack of up to three drawing previews, the visual signature of a folder. */
function PreviewStack({ previews }: { previews: string[] }) {
  if (previews.length === 0) return null;
  const transforms = ["rotate-[-6deg] translate-x-[-46px] translate-y-[4px]", "rotate-[5deg] translate-x-[44px] translate-y-[2px]", "rotate-0 -translate-y-[2px]"];
  const layered = previews.slice(0, 3).reverse();
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[-12px] flex justify-center" aria-hidden>
      {layered.map((src, i) => (
        <div
          key={src}
          className={cn(
            "absolute bottom-0 h-[72px] w-[108px] overflow-hidden rounded-[6px] bg-white shadow-card ring-1 ring-black/5 transition-transform duration-300 ease-out dark:[filter:invert(91%)_hue-rotate(180deg)]",
            transforms[i + (3 - layered.length)],
            "group-hover/card:-translate-y-1",
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- versioned API image */}
          <img src={src} alt="" draggable={false} loading="lazy" className="size-full object-contain p-1.5" />
        </div>
      ))}
    </div>
  );
}

/**
 * A folder presented as a project space. `space` is the full card used in
 * grids; `compact` is the slim pinned/project-list form.
 */
export function FolderCard({ id, variant = "space", surface = "grid" }: { id: string; variant?: "space" | "compact"; surface?: Surface }) {
  const folder = useWorkspace((s) => s.folders[id]);
  const summary = useWorkspace(
    useShallow((s) => {
      const x = folderSummary(s.folders, s.drawings, id);
      return { ...x, previews: x.previews.join("|") };
    }),
  );
  const renaming = useIsRenaming(id, surface);
  const setRenaming = useUi((s) => s.setRenaming);
  const actions = useWorkspaceActions();
  const item = { kind: "folder", id } as const;
  const onKey = useItemKeyboard(item, surface);
  const { isOver, dropProps } = useDropTarget(id, (dragged, target) => void actions.move(dragged.kind, dragged.id, target));
  if (!folder) return null;

  const previews = summary.previews ? summary.previews.split("|") : [];
  const title = renaming ? (
    <InlineRename
      value={folder.name}
      onCommit={(v) => {
        setRenaming(null);
        void actions.rename("folder", id, v);
      }}
      onCancel={() => setRenaming(null)}
    />
  ) : (
    <div className="truncate font-display text-[14.5px] leading-6 font-semibold tracking-[-0.01em]">{folder.name}</div>
  );

  const linkProps = {
    href: folderHref(id),
    onKeyDown: onKey,
    ...dragSourceProps(item),
    draggable: !renaming,
    ...dropProps,
    style: toneStyle(folder.color),
  };

  if (variant === "compact") {
    return (
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Link
            {...linkProps}
            className={cn(
              "tone group/card relative flex items-center gap-3 rounded-lg bg-surface p-3 shadow-card ring-1 ring-hairline outline-none",
              "transition-[box-shadow,background-color] duration-200 hover:shadow-lift focus-visible:ring-2 focus-visible:ring-ring",
              isOver && "bg-(--tone-wash) ring-2 ring-(--tone)",
            )}
          >
            <FolderGlyph color={folder.color} icon={folder.icon} size="lg" />
            <div className="min-w-0 flex-1">
              {title}
              <div className="truncate text-[12px] text-muted-foreground">
                {countLabel(summary.drawingCount, summary.folderCount)}
              </div>
            </div>
            <MoreButton item={item} surface={surface} />
          </Link>
        </ContextMenuTrigger>
        <ItemContextMenuContent item={item} surface={surface} />
      </ContextMenu>
    );
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          {...linkProps}
          className={cn(
            "tone group/card relative flex flex-col overflow-hidden rounded-lg bg-surface shadow-card ring-1 ring-hairline outline-none",
            "transition-[box-shadow,transform] duration-200 ease-out hover:-translate-y-px hover:shadow-lift focus-visible:ring-2 focus-visible:ring-ring",
            isOver && "-translate-y-px shadow-lift ring-2 ring-(--tone)",
          )}
        >
          <div className="relative h-[112px] overflow-hidden border-b border-(--tone-line) bg-(--tone-wash)">
            {folder.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- versioned API image
              <img src={folder.coverUrl} alt="" draggable={false} loading="lazy" className="absolute inset-0 size-full object-cover" />
            ) : (
              <>
                <div
                  aria-hidden
                  className="absolute inset-0 opacity-60"
                  style={{
                    backgroundImage: "radial-gradient(color-mix(in oklab, var(--tone) 30%, transparent) 1px, transparent 1px)",
                    backgroundSize: "12px 12px",
                  }}
                />
                <PreviewStack previews={previews} />
              </>
            )}
            {isOver && (
              <div className="absolute inset-0 grid place-items-center bg-(--tone-soft)/90 text-[12.5px] font-medium text-(--tone-ink)">
                Drop to move here
              </div>
            )}
            {folder.isPinned && (
              <span className="absolute top-2 left-2 grid size-6 place-items-center rounded-md bg-surface/90 text-muted-foreground shadow-card ring-1 ring-hairline" title="Pinned">
                <Pin className="size-3" />
              </span>
            )}
          </div>
          <div className="flex items-start gap-2.5 px-3 pt-3 pb-3">
            <FolderGlyph color={folder.color} icon={folder.icon} size="md" className="mt-0.5" />
            <div className="min-w-0 flex-1">
              {title}
              {folder.description && <p className="line-clamp-1 text-[12.5px] leading-5 text-muted-foreground">{folder.description}</p>}
              <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted-foreground tabular-nums">
                <span className="shrink-0 whitespace-nowrap">{countLabel(summary.drawingCount, summary.folderCount)}</span>
                {summary.lastModified && (
                  <>
                    <span aria-hidden className="text-faint">·</span>
                    <span className="truncate">Updated {relativeTime(summary.lastModified)}</span>
                  </>
                )}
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

export const folderGrid = "grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4";
