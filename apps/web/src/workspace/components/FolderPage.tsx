"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useShallow } from "zustand/react/shallow";
import {
  ArrowDownUp,
  Check,
  FilePlus2,
  FolderPlus,
  Import,
  LayoutGrid,
  List,
  PanelRight,
  Search,
  Star,
  X,
} from "lucide-react";
import { Button } from "@outpost/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@outpost/ui/components/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@outpost/ui/components/tooltip";
import { NAME_MAX, DESCRIPTION_MAX } from "@outpost/core/contracts";
import { cn } from "@outpost/ui/lib/utils";
import { useWorkspace } from "../store";
import { useUi, type GalleryView } from "../ui-store";
import { childFolders, countLabel, drawingsIn, folderSummary, sortDrawings, sortFolders, type SortKey } from "../tree";
import { useWorkspaceActions } from "../actions";
import { DrawingCard, DrawingRow, drawingGrid } from "./DrawingCard";
import { FolderCard, folderGrid } from "./FolderCard";
import { LoadGate } from "./Feed";
import { EditableText, FolderDetailsPanel } from "./FolderAppearance";
import { EmptyArt, EmptyState, FolderGlyph, Kbd, Section, relativeTime, toneStyle } from "./primitives";
import { PageBody, PageFrame, PageHeader } from "./WorkspaceLayout";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "updated", label: "Last modified" },
  { key: "name", label: "Name" },
  { key: "created", label: "Date created" },
];

/* ---------------------------------------------------------------- Toolbar */

export function GalleryToolbar({
  query,
  onQuery,
  favoritesOnly,
  onFavoritesOnly,
}: {
  query: string;
  onQuery: (q: string) => void;
  favoritesOnly: boolean;
  onFavoritesOnly: (v: boolean) => void;
}) {
  const sort = useUi((s) => s.sort);
  const setSort = useUi((s) => s.setSort);
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);

  return (
    <div className="mb-8 flex flex-wrap items-center gap-2">
      <label className="flex h-8 w-full items-center gap-2 rounded-md bg-surface px-2.5 shadow-card ring-1 ring-hairline focus-within:ring-2 focus-within:ring-ring sm:w-60">
        <Search className="size-3.5 shrink-0 text-faint" />
        <input
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onQuery("")}
          placeholder="Filter this folder"
          aria-label="Filter this folder"
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-faint"
        />
        {query && (
          <button type="button" aria-label="Clear filter" onClick={() => onQuery("")} className="text-faint hover:text-foreground">
            <X className="size-3.5" />
          </button>
        )}
      </label>
      <button
        type="button"
        aria-pressed={favoritesOnly}
        onClick={() => onFavoritesOnly(!favoritesOnly)}
        className={cn(
          "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] text-muted-foreground ring-1 ring-hairline outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          favoritesOnly && "bg-warning/10 text-foreground ring-warning/40",
        )}
      >
        <Star className={cn("size-3.5", favoritesOnly && "fill-warning text-warning")} /> Favorites
      </button>
      <div className="ml-auto flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="gap-1.5">
              <ArrowDownUp /> {SORTS.find((s) => s.key === sort)?.label}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">Sort by</DropdownMenuLabel>
            {SORTS.map((s) => (
              <DropdownMenuItem key={s.key} onSelect={() => setSort(s.key)}>
                {s.label}
                {sort === s.key && <Check className="ml-auto" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex rounded-md p-0.5 ring-1 ring-hairline" role="radiogroup" aria-label="Layout">
          {(["grid", "list"] as GalleryView[]).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={view === v}
              aria-label={v === "grid" ? "Grid view" : "List view"}
              onClick={() => setView(v)}
              className={cn(
                "grid size-6 place-items-center rounded-[4px] text-faint outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                view === v && "bg-surface text-foreground shadow-card ring-1 ring-hairline",
              )}
            >
              {v === "grid" ? <LayoutGrid className="size-3.5" /> : <List className="size-3.5" />}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A set of drawing ids rendered in the user's preferred layout. */
export function DrawingGallery({ ids, showLocation = false }: { ids: string[]; showLocation?: boolean }) {
  const view = useUi((s) => s.view);
  if (view === "list") {
    return (
      <div className="-mx-2 flex flex-col">
        {ids.map((id) => (
          <DrawingRow key={id} id={id} showLocation={showLocation} />
        ))}
      </div>
    );
  }
  return (
    <div className={drawingGrid}>
      {ids.map((id) => (
        <DrawingCard key={id} id={id} showLocation={showLocation} />
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------- Hero */

function FolderHero({ folderId }: { folderId: string }) {
  const folder = useWorkspace((s) => s.folders[folderId]);
  const summary = useWorkspace(
    useShallow((s) => {
      const x = folderSummary(s.folders, s.drawings, folderId);
      return { drawingCount: x.drawingCount, folderCount: x.folderCount, lastModified: x.lastModified };
    }),
  );
  const actions = useWorkspaceActions();
  const renaming = useUi((s) => s.renaming?.id === folderId && s.renaming.surface === "header");
  const setRenaming = useUi((s) => s.setRenaming);
  if (!folder) return null;

  return (
    <div className="mb-8 animate-rise" style={toneStyle(folder.color)}>
      {folder.coverUrl && (
        <div className="-mt-4 mb-6 overflow-hidden rounded-lg ring-1 ring-hairline sm:-mt-6">
          {/* eslint-disable-next-line @next/next/no-img-element -- versioned API image */}
          <img src={folder.coverUrl} alt="" className="h-40 w-full object-cover sm:h-48" />
        </div>
      )}
      <div className="flex items-start gap-4">
        <button
          type="button"
          aria-label="Customize folder"
          title="Customize"
          onClick={() => useUi.getState().setCustomizeTarget(folderId)}
          className="rounded-xl outline-none transition-transform hover:scale-[1.04] focus-visible:ring-2 focus-visible:ring-ring"
        >
          <FolderGlyph color={folder.color} icon={folder.icon} size="xl" />
        </button>
        <div className="min-w-0 flex-1 pt-0.5">
          {renaming ? (
            <EditableTitle
              value={folder.name}
              onDone={(v) => {
                setRenaming(null);
                if (v !== null) void actions.rename("folder", folderId, v);
              }}
            />
          ) : (
            <h1>
              <button
                type="button"
                title="Rename"
                onClick={() => setRenaming({ id: folderId, surface: "header" })}
                className="-mx-1.5 max-w-full truncate rounded-md px-1.5 text-left font-display text-[28px] leading-[1.2] font-semibold tracking-[-0.025em] outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                {folder.name}
              </button>
            </h1>
          )}
          <div className="mt-1 max-w-2xl">
            <EditableText
              label="Description"
              value={folder.description}
              placeholder="Add a description…"
              multiline
              maxLength={DESCRIPTION_MAX}
              onCommit={(v) => void actions.updateFolder(folderId, { description: v })}
              className="py-0.5 text-[14px] leading-relaxed text-muted-foreground"
            />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-muted-foreground">
            <span>{countLabel(summary.drawingCount, summary.folderCount)}</span>
            {summary.lastModified && (
              <>
                <span aria-hidden className="text-faint">·</span>
                <span>Updated {relativeTime(summary.lastModified)}</span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function EditableTitle({ value, onDone }: { value: string; onDone: (v: string | null) => void }) {
  const [draft, setDraft] = useState(value);
  return (
    <input
      autoFocus
      aria-label="New name"
      value={draft}
      maxLength={NAME_MAX}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => onDone(draft.trim() && draft.trim() !== value ? draft.trim() : null)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setDraft(value);
          onDone(null);
        }
      }}
      className="-mx-1.5 w-[calc(100%+0.75rem)] rounded-md bg-surface px-1.5 font-display text-[28px] leading-[1.2] font-semibold tracking-[-0.025em] outline-none ring-2 ring-ring/60"
    />
  );
}

/* ---------------------------------------------------------------- Content */

function FolderContents({ folderId }: { folderId: string }) {
  const actions = useWorkspaceActions();
  const sort = useUi((s) => s.sort);
  const [query, setQuery] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const folders = useWorkspace((s) => s.folders);
  const drawings = useWorkspace((s) => s.drawings);

  const { folderIds, drawingIds, total } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const subs = sortFolders(childFolders(folders, folderId), sort, (id) => folderSummary(folders, drawings, id)).filter(
      (f) => !favoritesOnly && (!q || f.name.toLowerCase().includes(q) || f.description.toLowerCase().includes(q)),
    );
    const own = drawingsIn(drawings, folderId);
    const ds = sortDrawings(own, sort).filter((d) => (!favoritesOnly || d.isFavorite) && (!q || d.title.toLowerCase().includes(q)));
    return {
      folderIds: subs.map((f) => f.id),
      drawingIds: ds.map((d) => d.id),
      total: childFolders(folders, folderId).length + own.length,
    };
  }, [folders, drawings, folderId, sort, query, favoritesOnly]);

  if (total === 0) {
    return (
      <EmptyState
        art={<EmptyArt kind="board" />}
        title="Nothing here yet"
        description="Start a drawing in this folder, group related work into a subfolder, or import an existing drawing file (.json, PNG or SVG)."
      >
        <Button variant="brand" size="sm" onClick={() => void actions.newDrawing(folderId)}>
          <FilePlus2 /> New drawing
        </Button>
        <Button size="sm" variant="outline" onClick={() => void actions.newFolder(folderId, "grid")}>
          <FolderPlus /> New folder
        </Button>
        <Button size="sm" variant="outline" onClick={() => void actions.importFiles(folderId)}>
          <Import /> Import
        </Button>
      </EmptyState>
    );
  }

  const filtered = query.trim() !== "" || favoritesOnly;

  return (
    <>
      <GalleryToolbar query={query} onQuery={setQuery} favoritesOnly={favoritesOnly} onFavoritesOnly={setFavoritesOnly} />
      {folderIds.length + drawingIds.length === 0 ? (
        <EmptyState
          compact
          art={<EmptyArt kind="search" />}
          title="No matches"
          description={favoritesOnly && !query ? "No favorites in this folder." : `Nothing in this folder matches “${query}”.`}
        >
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setQuery("");
              setFavoritesOnly(false);
            }}
          >
            Clear filters
          </Button>
        </EmptyState>
      ) : (
        <div className="space-y-12">
          {folderIds.length > 0 && (
            <Section title="Folders" count={folderIds.length}>
              <div className={folderGrid}>
                {folderIds.map((id) => (
                  <FolderCard key={id} id={id} />
                ))}
              </div>
            </Section>
          )}
          {(drawingIds.length > 0 || !filtered) && (
            <Section
              title="Drawings"
              count={drawingIds.length}
              action={
                <Button variant="ghost" size="sm" onClick={() => void actions.newDrawing(folderId)}>
                  <FilePlus2 /> New drawing
                </Button>
              }
            >
              {drawingIds.length > 0 ? (
                <DrawingGallery ids={drawingIds} />
              ) : (
                <button
                  type="button"
                  onClick={() => void actions.newDrawing(folderId)}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-hairline py-8 text-[13px] text-muted-foreground outline-none transition-colors hover:border-faint hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <FilePlus2 className="size-4" /> Start the first drawing in this folder <Kbd>⌥N</Kbd>
                </button>
              )}
            </Section>
          )}
        </div>
      )}
    </>
  );
}

export function FolderPage({ folderId }: { folderId: string }) {
  const exists = useWorkspace((s) => Boolean(s.folders[folderId]));
  const ready = useWorkspace((s) => s.loadState === "ready");
  const detailsOpen = useUi((s) => s.detailsOpen);
  const setDetailsOpen = useUi((s) => s.setDetailsOpen);

  const detailsToggle = exists ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Folder details"
          aria-pressed={detailsOpen}
          className={cn(detailsOpen && "bg-accent text-foreground")}
          onClick={() => setDetailsOpen(!detailsOpen)}
        >
          <PanelRight />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        Details <span className="ml-1 opacity-60">I</span>
      </TooltipContent>
    </Tooltip>
  ) : null;

  return (
    <PageFrame panel={exists && detailsOpen ? <FolderDetailsPanel folderId={folderId} /> : undefined}>
      <PageHeader folderId={exists ? folderId : null} actions={detailsToggle} />
      <PageBody>
        <LoadGate>
          {ready && !exists ? (
            <EmptyState art={<EmptyArt kind="folder" />} title="Folder not found" description="It may have been moved to the trash or deleted.">
              <Button size="sm" variant="outline" asChild>
                <Link href="/trash">Open trash</Link>
              </Button>
              <Button size="sm" variant="outline" asChild>
                <Link href="/">Back to Home</Link>
              </Button>
            </EmptyState>
          ) : (
            <>
              <FolderHero folderId={folderId} />
              <FolderContents folderId={folderId} />
            </>
          )}
        </LoadGate>
      </PageBody>
    </PageFrame>
  );
}
