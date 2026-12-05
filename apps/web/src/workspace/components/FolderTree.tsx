"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, FileText, Star } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { ContextMenu, ContextMenuTrigger } from "@sketchdoc/ui/components/context-menu";
import { cn } from "@sketchdoc/ui/lib/utils";
import { useWorkspace } from "../store";
import { useIsRenaming, useUi } from "../ui-store";
import { childFolders, drawingsIn } from "../tree";
import { drawingHref, folderHref, useWorkspaceActions } from "../actions";
import { dragSourceProps, useDropTarget } from "../dnd";
import { InlineRename } from "./InlineRename";
import { ItemContextMenuContent, useItemKeyboard } from "./ItemMenu";
import { FolderGlyph } from "./primitives";

const INDENT = 14;

/** Arrow-key navigation across visible tree rows (roving focus via the DOM). */
function onTreeArrowKeys(e: React.KeyboardEvent<HTMLElement>, opts: { expanded?: boolean; onToggle?: (open: boolean) => void }) {
  if (e.target !== e.currentTarget) return;
  const rows = Array.from((e.currentTarget.closest("[role=tree]") ?? document).querySelectorAll<HTMLElement>("[data-tree-row]"));
  const i = rows.indexOf(e.currentTarget);
  const focusAt = (n: number) => rows[Math.max(0, Math.min(rows.length - 1, n))]?.focus();
  switch (e.key) {
    case "ArrowDown":
      e.preventDefault();
      focusAt(i + 1);
      break;
    case "ArrowUp":
      e.preventDefault();
      focusAt(i - 1);
      break;
    case "Home":
      e.preventDefault();
      focusAt(0);
      break;
    case "End":
      e.preventDefault();
      focusAt(rows.length - 1);
      break;
    case "ArrowRight":
      if (opts.onToggle) {
        e.preventDefault();
        if (!opts.expanded) opts.onToggle(true);
        else focusAt(i + 1);
      }
      break;
    case "ArrowLeft": {
      e.preventDefault();
      if (opts.onToggle && opts.expanded) {
        opts.onToggle(false);
        break;
      }
      const parentRow = e.currentTarget.parentElement?.closest("[role=group]")?.previousElementSibling as HTMLElement | null;
      parentRow?.focus();
      break;
    }
  }
}

function rowClass(active: boolean, isOver: boolean) {
  return cn(
    "group/row relative flex h-[30px] w-full items-center gap-1.5 rounded-md pr-1.5 text-left text-[13px] outline-none select-none",
    "text-sidebar-foreground transition-colors hover:bg-sidebar-accent",
    "focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset",
    active && "bg-panel font-medium text-foreground shadow-card ring-1 ring-border hover:bg-panel",
    isOver && "bg-accent-soft text-accent-hover ring-1 ring-accent/40",
  );
}

function DrawingRow({ id, depth }: { id: string; depth: number }) {
  const drawing = useWorkspace((s) => s.drawings[id]);
  const renaming = useIsRenaming(id, "tree");
  const setRenaming = useUi((s) => s.setRenaming);
  const pathname = usePathname();
  const actions = useWorkspaceActions();
  const item = { kind: "drawing", id } as const;
  const onKey = useItemKeyboard(item, "tree");
  if (!drawing) return null;
  const active = pathname === drawingHref(id);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Link
          href={drawingHref(id)}
          role="treeitem"
          data-tree-row
          aria-current={active ? "page" : undefined}
          className={rowClass(active, false)}
          style={{ paddingLeft: depth * INDENT + 24 }}
          onKeyDown={(e) => {
            onKey(e);
            onTreeArrowKeys(e, {});
          }}
          {...dragSourceProps(item)}
          draggable={!renaming}
        >
          <FileText className="size-3.5 shrink-0 text-ink-4" />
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
            <span className="truncate">{drawing.title}</span>
          )}
          {drawing.isFavorite && !renaming && <Star className="ml-auto size-3 shrink-0 fill-warning text-warning" />}
        </Link>
      </ContextMenuTrigger>
      <ItemContextMenuContent item={item} surface="tree" />
    </ContextMenu>
  );
}

function FolderRow({ id, depth }: { id: string; depth: number }) {
  const folder = useWorkspace((s) => s.folders[id]);
  const childIds = useWorkspace(useShallow((s) => childFolders(s.folders, id).map((f) => f.id)));
  const drawingIds = useWorkspace(useShallow((s) => drawingsIn(s.drawings, id).map((d) => d.id)));
  const expanded = useUi((s) => Boolean(s.expanded[id]));
  const renaming = useIsRenaming(id, "tree");
  const { setExpanded, toggleExpanded, setRenaming } = useUi.getState();
  const pathname = usePathname();
  const actions = useWorkspaceActions();
  const item = { kind: "folder", id } as const;
  const onKey = useItemKeyboard(item, "tree");
  const { isOver, dropProps } = useDropTarget(id, (dragged, target) => void actions.move(dragged.kind, dragged.id, target));
  if (!folder) return null;

  const active = pathname === folderHref(id);
  const hasChildren = childIds.length + drawingIds.length > 0;

  return (
    <div {...dropProps}>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <Link
            href={folderHref(id)}
            role="treeitem"
            data-tree-row
            aria-expanded={expanded}
            aria-current={active ? "page" : undefined}
            className={rowClass(active, isOver)}
            style={{ paddingLeft: depth * INDENT + 4 }}
            onKeyDown={(e) => {
              onKey(e);
              onTreeArrowKeys(e, { expanded, onToggle: (open) => setExpanded(id, open) });
            }}
            {...dragSourceProps(item)}
            draggable={!renaming}
            onClick={() => setExpanded(id, true)}
          >
            <span
              role="button"
              tabIndex={-1}
              aria-label={expanded ? "Collapse folder" : "Expand folder"}
              className="grid size-[18px] shrink-0 place-items-center rounded-[4px] text-ink-4 hover:bg-foreground/8 hover:text-foreground"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                toggleExpanded(id);
              }}
            >
              <ChevronRight
                className={cn("size-3.5 transition-transform duration-150 ease-out", expanded && "rotate-90", !hasChildren && "opacity-0")}
              />
            </span>
            <FolderGlyph color={folder.color} icon={folder.icon} size="sm" />
            {renaming ? (
              <InlineRename
                value={folder.name}
                onCommit={(v) => {
                  setRenaming(null);
                  void actions.rename("folder", id, v);
                }}
                onCancel={() => setRenaming(null)}
              />
            ) : (
              <span className="truncate">{folder.name}</span>
            )}
            {!renaming && drawingIds.length > 0 && (
              <span className="ml-auto pl-1 text-[11px] text-ink-4 tabular-nums opacity-0 transition-opacity group-hover/row:opacity-100">
                {drawingIds.length}
              </span>
            )}
          </Link>
        </ContextMenuTrigger>
        <ItemContextMenuContent item={item} surface="tree" />
      </ContextMenu>
      {expanded && hasChildren && (
        <div role="group" className="relative">
          <span aria-hidden className="absolute top-0 bottom-1 w-px bg-sidebar-border" style={{ left: depth * INDENT + 13 }} />
          {childIds.map((cid) => (
            <FolderRow key={cid} id={cid} depth={depth + 1} />
          ))}
          {drawingIds.map((did) => (
            <DrawingRow key={did} id={did} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function FolderTree() {
  const rootFolderIds = useWorkspace(useShallow((s) => childFolders(s.folders, null).map((f) => f.id)));
  const rootDrawingIds = useWorkspace(useShallow((s) => drawingsIn(s.drawings, null).map((d) => d.id)));
  return (
    <div role="tree" aria-label="Folders" className="flex flex-col gap-px">
      {rootFolderIds.map((id) => (
        <FolderRow key={id} id={id} depth={0} />
      ))}
      {rootDrawingIds.map((id) => (
        <DrawingRow key={id} id={id} depth={0} />
      ))}
    </div>
  );
}
