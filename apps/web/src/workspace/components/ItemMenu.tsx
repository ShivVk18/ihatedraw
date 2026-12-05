"use client";

/**
 * One definition of the folder/drawing actions, rendered either as a
 * right-click context menu or a "⋯" dropdown so both stay in sync.
 */
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import {
  Copy,
  ExternalLink,
  FilePlus2,
  FolderInput,
  FolderPlus,
  Import,
  Link2,
  Paintbrush,
  Pencil,
  Pin,
  PinOff,
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
} from "@sketchdoc/ui/components/context-menu";
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from "@sketchdoc/ui/components/dropdown-menu";
import { useWorkspace } from "../store";
import { useUi, type ItemRef, type Surface } from "../ui-store";
import { drawingHref, folderHref, useWorkspaceActions } from "../actions";

interface Entry {
  key: string;
  label: string;
  icon: ReactNode;
  shortcut?: string;
  destructive?: boolean;
  onSelect: () => void;
}

async function copyLink(path: string) {
  try {
    await navigator.clipboard.writeText(new URL(path, window.location.origin).toString());
    toast.success("Link copied");
  } catch {
    toast.error("Couldn’t copy link");
  }
}

function useEntries(item: ItemRef, surface: Surface): Entry[][] {
  const actions = useWorkspaceActions();
  const pathname = usePathname();
  const ui = useUi.getState();
  const isFavorite = useWorkspace((s) => (item.kind === "drawing" ? Boolean(s.drawings[item.id]?.isFavorite) : false));
  const isPinned = useWorkspace((s) => (item.kind === "folder" ? Boolean(s.folders[item.id]?.isPinned) : false));
  const icon = "size-4";

  const rename: Entry = { key: "rename", label: "Rename", icon: <Pencil className={icon} />, shortcut: "F2", onSelect: () => ui.setRenaming({ id: item.id, surface }) };
  const move: Entry = { key: "move", label: "Move to…", icon: <FolderInput className={icon} />, shortcut: "M", onSelect: () => ui.setMoveTarget(item) };
  const trash: Entry = {
    key: "trash",
    label: "Move to trash",
    icon: <Trash2 className={icon} />,
    shortcut: "Del",
    destructive: true,
    onSelect: () => void actions.trash(item.kind, item.id, pathname),
  };

  if (item.kind === "folder") {
    return [
      [{ key: "open", label: "Open", icon: <ExternalLink className={icon} />, onSelect: () => actions.openFolder(item.id) }],
      [
        { key: "new-drawing", label: "New drawing", icon: <FilePlus2 className={icon} />, onSelect: () => void actions.newDrawing(item.id) },
        { key: "new-folder", label: "New folder", icon: <FolderPlus className={icon} />, onSelect: () => void actions.newFolder(item.id, surface) },
        { key: "import", label: "Import file…", icon: <Import className={icon} />, onSelect: () => void actions.importFiles(item.id) },
      ],
      [
        {
          key: "pin",
          label: isPinned ? "Unpin from Home" : "Pin to Home",
          icon: isPinned ? <PinOff className={icon} /> : <Pin className={icon} />,
          shortcut: "P",
          onSelect: () => void actions.togglePin(item.id),
        },
        { key: "customize", label: "Customize…", icon: <Paintbrush className={icon} />, onSelect: () => ui.setCustomizeTarget(item.id) },
        rename,
        move,
        { key: "link", label: "Copy link", icon: <Link2 className={icon} />, onSelect: () => void copyLink(folderHref(item.id)) },
      ],
      [trash],
    ];
  }
  return [
    [{ key: "open", label: "Open", icon: <ExternalLink className={icon} />, shortcut: "↵", onSelect: () => actions.openDrawing(item.id) }],
    [
      {
        key: "favorite",
        label: isFavorite ? "Remove from favorites" : "Add to favorites",
        icon: isFavorite ? <StarOff className={icon} /> : <Star className={icon} />,
        shortcut: "S",
        onSelect: () => void actions.toggleFavorite(item.id),
      },
      { key: "duplicate", label: "Duplicate", icon: <Copy className={icon} />, onSelect: () => void actions.duplicate(item.id) },
      rename,
      move,
      { key: "link", label: "Copy link", icon: <Link2 className={icon} />, onSelect: () => void copyLink(drawingHref(item.id)) },
    ],
    [trash],
  ];
}

export function ItemContextMenuContent({ item, surface }: { item: ItemRef; surface: Surface }) {
  const groups = useEntries(item, surface);
  return (
    <ContextMenuContent className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
      {groups.map((group, i) => (
        <div key={i}>
          {i > 0 && <ContextMenuSeparator />}
          {group.map((e) => (
            <ContextMenuItem key={e.key} onSelect={e.onSelect} variant={e.destructive ? "destructive" : "default"}>
              {e.icon}
              {e.label}
              {e.shortcut && <ContextMenuShortcut>{e.shortcut}</ContextMenuShortcut>}
            </ContextMenuItem>
          ))}
        </div>
      ))}
    </ContextMenuContent>
  );
}

export function ItemDropdownContent({
  item,
  surface,
  align = "end",
}: {
  item: ItemRef;
  surface: Surface;
  align?: "start" | "end";
}) {
  const groups = useEntries(item, surface);
  return (
    <DropdownMenuContent align={align} className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
      {groups.map((group, i) => (
        <div key={i}>
          {i > 0 && <DropdownMenuSeparator />}
          {group.map((e) => (
            <DropdownMenuItem key={e.key} onSelect={e.onSelect} variant={e.destructive ? "destructive" : "default"}>
              {e.icon}
              {e.label}
              {e.shortcut && <DropdownMenuShortcut>{e.shortcut}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          ))}
        </div>
      ))}
    </DropdownMenuContent>
  );
}

/**
 * Keyboard handling shared by tree rows and cards: Enter opens, F2 renames,
 * Delete trashes, S stars a drawing, P pins a folder, M moves.
 */
export function useItemKeyboard(item: ItemRef, surface: Surface) {
  const actions = useWorkspaceActions();
  const pathname = usePathname();
  return (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.altKey) return;
    const ui = useUi.getState();
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "F2") {
      e.preventDefault();
      ui.setRenaming({ id: item.id, surface });
    } else if (e.key === "Delete" || (e.key === "Backspace" && mod)) {
      e.preventDefault();
      void actions.trash(item.kind, item.id, pathname);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (item.kind === "drawing") actions.openDrawing(item.id);
      else if (pathname !== folderHref(item.id)) actions.openFolder(item.id);
    } else if (!mod && e.key.toLowerCase() === "s" && item.kind === "drawing") {
      e.preventDefault();
      void actions.toggleFavorite(item.id);
    } else if (!mod && e.key.toLowerCase() === "p" && item.kind === "folder") {
      e.preventDefault();
      void actions.togglePin(item.id);
    } else if (!mod && e.key.toLowerCase() === "m") {
      e.preventDefault();
      ui.setMoveTarget(item);
    }
  };
}
