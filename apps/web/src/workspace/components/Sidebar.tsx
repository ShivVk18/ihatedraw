"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import {
  Check,
  ChevronsUpDown,
  Clock,
  FilePlus2,
  FolderPlus,
  House,
  Import,
  Keyboard,
  LayoutGrid,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Settings,
  Star,
  Sun,
  Trash2,
} from "lucide-react";
import { useTheme } from "next-themes";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@sketchdoc/ui/components/dropdown-menu";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@sketchdoc/ui/components/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@sketchdoc/ui/components/tooltip";
import { cn } from "@sketchdoc/ui/lib/utils";
import { useWorkspace } from "../store";
import { useUi } from "../ui-store";
import { byName } from "../tree";
import { folderHref, useWorkspaceActions } from "../actions";
import { FAVORITES_TARGET, TRASH_TARGET, useDropTarget, type DropHandler } from "../dnd";
import { FolderTree } from "./FolderTree";
import { InlineRename } from "./InlineRename";
import { FolderGlyph, Kbd, LogoMark } from "./primitives";

/** Folder id of the current page, used as the target for "New …" actions. */
export function useCurrentFolderId(): string | null {
  const pathname = usePathname();
  const folders = useWorkspace((s) => s.folders);
  const drawings = useWorkspace((s) => s.drawings);
  const [, seg, id] = pathname.split("/");
  if (seg === "folders" && id && folders[id]) return id;
  if (seg === "d" && id) return drawings[id]?.folderId ?? null;
  return null;
}

/* ------------------------------------------------------------- Nav items */

function NavItem({
  href,
  icon,
  label,
  count,
  shortcut,
  collapsed,
  drop,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  count?: number;
  shortcut?: string;
  collapsed: boolean;
  /** Makes the item a drop target: Trash (danger tone) or Favorites (accent tone). */
  drop?: { target: typeof TRASH_TARGET | typeof FAVORITES_TARGET; onDrop: DropHandler };
}) {
  const pathname = usePathname();
  const active = pathname === href;
  const { isOver, dropProps } = useDropTarget(drop?.target, drop?.onDrop);
  const danger = drop?.target === TRASH_TARGET;
  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      {...dropProps}
      className={cn(
        "group/nav flex h-[30px] items-center gap-2.5 rounded-md text-[13px] text-sidebar-foreground outline-none transition-colors",
        collapsed ? "w-[34px] justify-center" : "px-2",
        "hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        active && "bg-panel font-medium text-foreground shadow-card ring-1 ring-border hover:bg-panel",
        isOver && danger && "bg-destructive/10 text-destructive ring-1 ring-destructive/40",
        isOver && !danger && "bg-accent-soft text-accent ring-1 ring-accent/40",
      )}
    >
      <span className={cn("shrink-0 text-muted-foreground [&_svg]:size-4", active && "text-foreground")}>{icon}</span>
      {!collapsed && (
        <>
          <span className="flex-1 truncate">{label}</span>
          {count !== undefined && count > 0 && <span className="text-[11.5px] text-ink-4 tabular-nums">{count}</span>}
          {shortcut && !count && (
            <span aria-hidden className="hidden gap-0.5 opacity-0 transition-opacity group-hover/nav:opacity-100 lg:flex">
              {shortcut.split(" ").map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          )}
        </>
      )}
    </Link>
  );
  if (!collapsed) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right">
        {label}
        {shortcut && <span className="ml-2 opacity-60">{shortcut}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

/* ---------------------------------------------------- Workspace switcher */

function ThemeItems() {
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
      <DropdownMenuRadioItem value="light">
        <Sun /> Light
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="dark">
        <Moon /> Dark
      </DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="system">
        <Monitor /> System
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

function WorkspaceSwitcher({ collapsed }: { collapsed: boolean }) {
  const name = useWorkspace((s) => s.settings.workspaceName);
  const counts = useWorkspace(useShallow((s) => ({ f: Object.keys(s.folders).length, d: Object.keys(s.drawings).length })));
  const actions = useWorkspaceActions();
  const [renaming, setRenaming] = useState(false);
  const setShortcutsOpen = useUi((s) => s.setShortcutsOpen);

  if (renaming && !collapsed) {
    return (
      <div className="flex h-9 items-center gap-2 px-1.5">
        <LogoMark className="size-6 shrink-0" />
        <InlineRename
          value={name}
          onCommit={(v) => {
            setRenaming(false);
            void actions.renameWorkspace(v);
          }}
          onCancel={() => setRenaming(false)}
        />
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Workspace menu"
          className={cn(
            "flex h-9 min-w-0 items-center gap-2 rounded-md text-left outline-none transition-colors hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent",
            collapsed ? "w-[34px] justify-center" : "flex-1 px-1.5",
          )}
        >
          <LogoMark className="size-6 shrink-0" />
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-[13.5px] leading-4 font-semibold tracking-[-0.01em]">{name}</span>
                <span className="block truncate text-[11px] leading-4 text-muted-foreground">SketchDoc</span>
              </span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-ink-4" />
            </>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">Workspaces</DropdownMenuLabel>
        <DropdownMenuItem className="gap-2.5 py-2" onSelect={() => toast(`You’re in ${name}`)}>
          <LogoMark className="size-7" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{name}</span>
            <span className="block text-xs text-muted-foreground">
              {counts.d} drawings · {counts.f} folders
            </span>
          </span>
          <Check className="text-accent" />
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setRenaming(true)} disabled={collapsed}>
          <Pencil /> Rename workspace
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Sun /> Appearance
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-40">
            <ThemeItems />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={() => setShortcutsOpen(true)}>
          <Keyboard /> Keyboard shortcuts <DropdownMenuShortcut>?</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <Settings /> Settings <DropdownMenuShortcut>G S</DropdownMenuShortcut>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ------------------------------------------------------------ Quick create */

export function NewMenu({ folderId, children, align = "start" }: { folderId: string | null; children: React.ReactNode; align?: "start" | "end" }) {
  const actions = useWorkspaceActions();
  const folderName = useWorkspace((s) => (folderId ? s.folders[folderId]?.name : null));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        <DropdownMenuLabel className="truncate text-[11px] font-medium text-muted-foreground">
          Create in {folderName ?? "Workspace"}
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => void actions.newDrawing(folderId)}>
          <FilePlus2 /> New drawing <DropdownMenuShortcut>⌥N</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void actions.newFolder(folderId)}>
          <FolderPlus /> New folder <DropdownMenuShortcut>⌥⇧N</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void actions.importFiles(folderId)}>
          <Import /> Import file…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ----------------------------------------------------------------- Sidebar */

export function Sidebar({ className, forceExpanded = false }: { className?: string; forceExpanded?: boolean }) {
  const actions = useWorkspaceActions();
  const pathname = usePathname();
  const collapsedPref = useUi((s) => s.sidebarCollapsed);
  const collapsed = collapsedPref && !forceExpanded;
  const setCollapsed = useUi((s) => s.setSidebarCollapsed);
  const favoriteCount = useWorkspace((s) => Object.values(s.drawings).filter((d) => d.isFavorite).length);
  const trashCount = useWorkspace((s) => s.trash.folders.length + s.trash.drawings.length);
  const pinned = useWorkspace(useShallow((s) => Object.values(s.folders).filter((f) => f.isPinned).sort(byName).map((f) => f.id)));
  const folders = useWorkspace((s) => s.folders);
  const isEmpty = useWorkspace((s) => Object.keys(s.folders).length + Object.keys(s.drawings).length === 0);
  const loadState = useWorkspace((s) => s.loadState);
  const { isOver, dropProps } = useDropTarget(null, (item) => void actions.move(item.kind, item.id, null));

  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        "flex h-full shrink-0 flex-col bg-sidebar transition-[width] duration-200 ease-out",
        collapsed ? "w-[52px] items-center" : "w-[248px]",
        className,
      )}
    >
      <div className={cn("flex items-center gap-1 pt-2.5 pb-2", collapsed ? "flex-col px-2" : "px-2.5")}>
        <WorkspaceSwitcher collapsed={collapsed} />
        {!forceExpanded && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={() => setCollapsed(!collapsed)}
                className="grid size-7 shrink-0 place-items-center rounded-md text-ink-4 outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {collapsed ? "Expand" : "Collapse"} sidebar <span className="ml-1 opacity-60">⌘\</span>
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <nav className={cn("flex flex-col gap-px", collapsed ? "items-center px-2" : "px-2.5")} aria-label="Sections">
        <NavItem collapsed={collapsed} href="/" icon={<House />} label="Home" shortcut="G H" />
        <NavItem collapsed={collapsed} href="/projects" icon={<LayoutGrid />} label="All projects" shortcut="G P" />
        <NavItem collapsed={collapsed} href="/recent" icon={<Clock />} label="Recent" shortcut="G R" />
        <NavItem
          collapsed={collapsed}
          href="/favorites"
          icon={<Star />}
          label="Favorites"
          count={favoriteCount}
          shortcut="G F"
          drop={{ target: FAVORITES_TARGET, onDrop: (item) => void actions.toggleFavorite(item.id) }}
        />
        <NavItem
          collapsed={collapsed}
          href="/trash"
          icon={<Trash2 />}
          label="Trash"
          count={trashCount}
          shortcut="G T"
          drop={{ target: TRASH_TARGET, onDrop: (item) => void actions.trash(item.kind, item.id, pathname) }}
        />
      </nav>

      {collapsed ? (
        <div className="mt-3 flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto border-t border-sidebar-border px-2 pt-3">
          {pinned.map((id) =>
            folders[id] ? (
              <Tooltip key={id}>
                <TooltipTrigger asChild>
                  <Link
                    href={folderHref(id)}
                    aria-label={folders[id].name}
                    className="grid size-[34px] place-items-center rounded-md outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  >
                    <FolderGlyph color={folders[id].color} icon={folders[id].icon} size="sm" />
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right">{folders[id].name}</TooltipContent>
              </Tooltip>
            ) : null,
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label="New folder at root"
                onClick={() => void actions.newFolder(null, "grid")}
                className="grid size-[34px] place-items-center rounded-md text-ink-4 outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <Plus className="size-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">New folder</TooltipContent>
          </Tooltip>
        </div>
      ) : (
        <>
          <div className="group/folders mt-5 flex items-center justify-between pr-2.5 pl-4.5 pb-1">
            <span className="text-[11.5px] font-medium text-muted-foreground">Folders</span>
            <div className="flex gap-0.5">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="New drawing at root"
                    onClick={() => void actions.newDrawing(null)}
                    className="grid size-6 place-items-center rounded-md text-ink-4 outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  >
                    <FilePlus2 className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>New drawing</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="New folder at root"
                    onClick={() => void actions.newFolder(null, "tree")}
                    className="grid size-6 place-items-center rounded-md text-ink-4 outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                  >
                    <FolderPlus className="size-3.5" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>New folder</TooltipContent>
              </Tooltip>
            </div>
          </div>

          <ContextMenu>
            <ContextMenuTrigger asChild>
              <div
                {...dropProps}
                className={cn(
                  "min-h-0 flex-1 overflow-y-auto px-2.5 pb-4 transition-colors",
                  isOver && "bg-accent-soft/60 ring-1 ring-accent/30 ring-inset",
                )}
              >
                {loadState !== "ready" && isEmpty ? (
                  <div className="space-y-2 px-2 pt-1.5" aria-hidden>
                    {[72, 56, 80, 44, 64].map((w, i) => (
                      <div key={i} className="flex items-center gap-2">
                        <div className="size-4 animate-pulse rounded-[4px] bg-sidebar-accent" />
                        <div className="h-3 animate-pulse rounded bg-sidebar-accent" style={{ width: `${w}%` }} />
                      </div>
                    ))}
                  </div>
                ) : isEmpty ? (
                  <button
                    type="button"
                    onClick={() => void actions.newFolder(null, "tree")}
                    className="mx-1 mt-1 flex w-[calc(100%-0.5rem)] items-center gap-2 rounded-md border border-dashed border-border px-2.5 py-2 text-left text-[12.5px] text-muted-foreground outline-none hover:border-ink-4 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <FolderPlus className="size-3.5" /> Create your first folder
                  </button>
                ) : (
                  <FolderTree />
                )}
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-52">
              <ContextMenuItem onSelect={() => void actions.newDrawing(null)}>
                <FilePlus2 /> New drawing
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => void actions.newFolder(null, "tree")}>
                <FolderPlus /> New folder
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => void actions.importFiles(null)}>
                <Import /> Import file…
              </ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </>
      )}

      <div className={cn("mt-auto border-t border-sidebar-border py-2", collapsed ? "flex w-full justify-center px-2" : "px-2.5")}>
        <NavItem collapsed={collapsed} href="/settings" icon={<Settings />} label="Settings" shortcut="G S" />
      </div>
    </aside>
  );
}
