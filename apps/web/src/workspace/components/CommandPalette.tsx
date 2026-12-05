"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import { useTheme } from "next-themes";
import {
  Clock,
  CornerDownLeft,
  FilePlus2,
  FileText,
  FolderPlus,
  House,
  Import,
  Keyboard,
  LayoutGrid,
  Moon,
  PanelLeft,
  Plus,
  Settings,
  Star,
  Trash2,
} from "lucide-react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@outpost/ui/components/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@outpost/ui/components/dialog";
import { toast } from "sonner";
import { useWorkspace } from "../store";
import { useUi } from "../ui-store";
import { byName, canMoveFolder, folderPath, locationLabel, searchWorkspace } from "../tree";
import { drawingHref, useWorkspaceActions } from "../actions";
import { useCurrentFolderId } from "./Sidebar";
import { FolderGlyph, Kbd } from "./primitives";

export const SHORTCUTS: { group: string; items: [string, string][] }[] = [
  {
    group: "General",
    items: [
      ["⌘ K", "Search & commands"],
      ["N", "Quick create"],
      ["⌥ N", "New drawing in current folder"],
      ["⌥ ⇧ N", "New folder in current folder"],
      ["⌘ \\", "Toggle sidebar"],
      ["I", "Toggle folder details"],
      ["?", "Keyboard shortcuts"],
    ],
  },
  {
    group: "Go to",
    items: [
      ["G H", "Home"],
      ["G P", "All projects"],
      ["G R", "Recent"],
      ["G F", "Favorites"],
      ["G T", "Trash"],
      ["G S", "Settings"],
    ],
  },
  {
    group: "Selected item",
    items: [
      ["↑ ↓ ← →", "Move through the folder tree"],
      ["↵", "Open"],
      ["F2", "Rename"],
      ["S", "Star / unstar drawing"],
      ["P", "Pin / unpin folder"],
      ["M", "Move to…"],
      ["Del", "Move to trash"],
    ],
  },
  { group: "Editor", items: [["⌘ S", "Save now"], ["⌘ ⇧ E", "Export menu"], ["⌘ .", "Focus mode"]] },
];

function Row({ icon, label, hint, shortcut }: { icon: ReactNode; label: ReactNode; hint?: string; shortcut?: string }) {
  return (
    <>
      <span className="text-muted-foreground [&_svg]:size-4">{icon}</span>
      {/* flex-1: the item's built-in (hidden) check icon also uses ml-auto. */}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {hint && <span className="max-w-[45%] truncate pl-4 text-[12px] text-faint">{hint}</span>}
      {shortcut && (
        <span className="pl-2">
          <span className="flex gap-0.5">
            {shortcut.split(" ").map((k, i) => (
              <Kbd key={i}>{k}</Kbd>
            ))}
          </span>
        </span>
      )}
    </>
  );
}

interface Cmd {
  id: string;
  label: string;
  icon: ReactNode;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

export function CommandPalette() {
  const mode = useUi((s) => s.palette);
  const openPalette = useUi((s) => s.openPalette);
  const [query, setQuery] = useState("");
  const { folders, drawings } = useWorkspace(useShallow((s) => ({ folders: s.folders, drawings: s.drawings })));
  const actions = useWorkspaceActions();
  const currentFolderId = useCurrentFolderId();
  const { resolvedTheme, setTheme } = useTheme();
  const here = currentFolderId ? folders[currentFolderId]?.name ?? "Workspace" : "Workspace";
  const q = query.trim();

  const close = () => {
    openPalette(null);
    setQuery("");
  };
  const run = (fn: () => void) => {
    close();
    fn();
  };

  const commands: { group: string; items: Cmd[] }[] = useMemo(() => {
    const ui = useUi.getState();
    return [
      {
        group: "Create",
        items: [
          { id: "new-drawing", label: "New drawing", icon: <FilePlus2 />, shortcut: "⌥ N", run: () => void actions.newDrawing(currentFolderId) },
          { id: "new-folder", label: "New folder", icon: <FolderPlus />, shortcut: "⌥ ⇧ N", run: () => void actions.newFolder(currentFolderId) },
          { id: "import", label: "Import file…", icon: <Import />, keywords: "open upload json png svg", run: () => void actions.importFiles(currentFolderId) },
        ],
      },
      {
        group: "Go to",
        items: [
          { id: "go-home", label: "Home", icon: <House />, shortcut: "G H", run: () => actions.navigate("/") },
          { id: "go-projects", label: "All projects", icon: <LayoutGrid />, shortcut: "G P", run: () => actions.navigate("/projects") },
          { id: "go-recent", label: "Recent", icon: <Clock />, shortcut: "G R", run: () => actions.navigate("/recent") },
          { id: "go-favorites", label: "Favorites", icon: <Star />, shortcut: "G F", run: () => actions.navigate("/favorites") },
          { id: "go-trash", label: "Trash", icon: <Trash2 />, shortcut: "G T", run: () => actions.navigate("/trash") },
          { id: "go-settings", label: "Settings", icon: <Settings />, shortcut: "G S", run: () => actions.navigate("/settings") },
        ],
      },
      {
        group: "Preferences",
        items: [
          { id: "theme", label: resolvedTheme === "dark" ? "Switch to light theme" : "Switch to dark theme", icon: <Moon />, keywords: "dark light mode appearance", run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark") },
          { id: "sidebar", label: "Toggle sidebar", icon: <PanelLeft />, shortcut: "⌘ \\", run: () => ui.setSidebarCollapsed(!ui.sidebarCollapsed) },
          { id: "shortcuts", label: "Keyboard shortcuts", icon: <Keyboard />, shortcut: "?", run: () => ui.setShortcutsOpen(true) },
        ],
      },
    ];
  }, [actions, currentFolderId, resolvedTheme, setTheme]);

  const hits = useMemo(() => {
    if (q) return searchWorkspace(folders, drawings, q).slice(0, 30);
    return Object.values(drawings)
      .filter((d) => d.lastOpenedAt)
      .sort((a, b) => b.lastOpenedAt!.localeCompare(a.lastOpenedAt!))
      .slice(0, 5)
      .map((d) => ({ kind: "drawing" as const, id: d.id, name: d.title, location: locationLabel(folders, d.folderId), score: 0 }));
  }, [q, folders, drawings]);

  const matchingCommands = commands
    .map((g) => ({
      ...g,
      items: g.items.filter((c) => !q || `${c.label} ${c.keywords ?? ""}`.toLowerCase().includes(q.toLowerCase())),
    }))
    .filter((g) => g.items.length > 0);

  const createTargets = useMemo(() => {
    const list = Object.values(folders)
      .filter((f) => !q || f.name.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => byName({ name: locationLabel(folders, a.id) }, { name: locationLabel(folders, b.id) }))
      .slice(0, 8);
    return list;
  }, [folders, q]);

  const createNamed = async (kind: "drawing" | "folder", folderId: string | null) => {
    const ws = useWorkspace.getState();
    try {
      if (kind === "drawing") {
        const d = await ws.createDrawing(folderId, q || undefined);
        actions.navigate(drawingHref(d.id));
      } else {
        const f = await ws.createFolder(folderId, { name: q || undefined });
        toast.success(`Created folder “${f.name}”`, { action: { label: "Open", onClick: () => actions.openFolder(f.id) } });
      }
    } catch (err) {
      toast.error(`Couldn’t create ${kind}`, { description: err instanceof Error ? err.message : undefined });
    }
  };

  return (
    <CommandDialog
      open={mode !== null}
      onOpenChange={(o) => (o ? undefined : close())}
      title={mode === "create" ? "Quick create" : "Search"}
      description={mode === "create" ? "Create a drawing or folder" : "Search folders and drawings or run a command"}
      className="top-[18%] max-w-[600px]! shadow-float ring-1 ring-hairline sm:max-w-[600px]!"
    >
      {/* Ranking is done here, so cmdk's own filter is disabled. */}
      <Command shouldFilter={false} loop>
        <CommandInput
          placeholder={mode === "create" ? "Name it, or pick where to create…" : "Search folders and drawings…"}
          value={query}
          onValueChange={setQuery}
        />
        <CommandList className="max-h-[min(420px,60vh)]">
          {mode === "create" ? (
            <>
              <CommandGroup heading={`In ${here}`}>
                <CommandItem value="create-drawing-here" onSelect={() => run(() => void createNamed("drawing", currentFolderId))}>
                  <Row icon={<FilePlus2 />} label={q ? <>New drawing “<b>{q}</b>”</> : "New drawing"} shortcut="↵" />
                </CommandItem>
                <CommandItem value="create-folder-here" onSelect={() => run(() => void createNamed("folder", currentFolderId))}>
                  <Row icon={<FolderPlus />} label={q ? <>New folder “<b>{q}</b>”</> : "New folder"} />
                </CommandItem>
                {!q && (
                  <CommandItem value="create-import" onSelect={() => run(() => void actions.importFiles(currentFolderId))}>
                    <Row icon={<Import />} label="Import file…" />
                  </CommandItem>
                )}
              </CommandGroup>
              {createTargets.length > 0 && (
                <CommandGroup heading="New drawing in…">
                  {createTargets.map((f) => (
                    <CommandItem key={f.id} value={`create-in-${f.id}`} onSelect={() => run(() => void createNamed("drawing", f.id))}>
                      <Row icon={<FolderGlyph color={f.color} icon={f.icon} size="xs" />} label={f.name} hint={locationLabel(folders, f.parentId)} />
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </>
          ) : (
            <>
              <CommandEmpty>No results for “{query}”.</CommandEmpty>
              {hits.length > 0 && (
                <CommandGroup heading={q ? "Folders & drawings" : "Recently opened"}>
                  {hits.map((h) => {
                    const f = h.kind === "folder" ? folders[h.id] : undefined;
                    return (
                      <CommandItem
                        key={`${h.kind}:${h.id}`}
                        value={`${h.kind}:${h.id}`}
                        onSelect={() => run(() => (h.kind === "drawing" ? actions.openDrawing(h.id) : actions.openFolder(h.id)))}
                      >
                        <Row icon={f ? <FolderGlyph color={f.color} icon={f.icon} size="xs" /> : <FileText />} label={h.name} hint={h.location} />
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              )}
              {q && (
                <CommandGroup heading="Create">
                  <CommandItem value="create-from-query" onSelect={() => run(() => void createNamed("drawing", currentFolderId))}>
                    <Row icon={<Plus />} label={<>New drawing “<b>{q}</b>”</>} hint={`in ${here}`} />
                  </CommandItem>
                </CommandGroup>
              )}
              {matchingCommands.map((g) => (
                <CommandGroup key={g.group} heading={g.group}>
                  {g.items.map((c) => (
                    <CommandItem key={c.id} value={c.id} onSelect={() => run(c.run)}>
                      <Row icon={c.icon} label={c.label} shortcut={c.shortcut} />
                    </CommandItem>
                  ))}
                </CommandGroup>
              ))}
            </>
          )}
        </CommandList>
        <div className="flex items-center gap-3 border-t border-hairline px-3 py-2 text-[11.5px] text-faint">
          <span className="flex items-center gap-1">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> navigate
          </span>
          <span className="flex items-center gap-1">
            <Kbd>
              <CornerDownLeft className="size-2.5" />
            </Kbd>{" "}
            open
          </span>
          <span className="ml-auto flex items-center gap-1">
            <Kbd>esc</Kbd> close
          </span>
        </div>
      </Command>
    </CommandDialog>
  );
}

/* -------------------------------------------------------------------- Move */

export function MoveDialog() {
  const target = useUi((s) => s.moveTarget);
  const setTarget = useUi((s) => s.setMoveTarget);
  const folders = useWorkspace((s) => s.folders);
  const drawings = useWorkspace((s) => s.drawings);
  const actions = useWorkspaceActions();

  const options = useMemo(() => {
    if (!target) return [];
    const currentParent = target.kind === "folder" ? folders[target.id]?.parentId ?? null : drawings[target.id]?.folderId ?? null;
    const valid = (id: string | null) => (target.kind === "folder" ? canMoveFolder(folders, target.id, id) : id !== currentParent);
    const list = Object.values(folders)
      .filter((f) => valid(f.id))
      .map((f) => ({ id: f.id as string | null, folder: f, label: f.name, path: locationLabel(folders, f.parentId), depth: folderPath(folders, f.id).length }))
      .sort((a, b) => byName({ name: `${a.path}/${a.label}` }, { name: `${b.path}/${b.label}` }));
    if (valid(null)) list.unshift({ id: null, folder: undefined!, label: "Workspace (top level)", path: "", depth: 0 });
    return list;
  }, [target, folders, drawings]);

  const name = target ? (target.kind === "folder" ? folders[target.id]?.name : drawings[target.id]?.title) : "";

  return (
    <CommandDialog
      open={Boolean(target)}
      onOpenChange={(open) => !open && setTarget(null)}
      title={`Move “${name}”`}
      description="Choose a destination folder"
      className="top-[18%] max-w-[520px]! shadow-float ring-1 ring-hairline sm:max-w-[520px]!"
    >
      <Command loop>
        <CommandInput placeholder={`Move “${name}” to…`} />
        <CommandList>
          <CommandEmpty>No matching folders.</CommandEmpty>
          <CommandGroup heading="Destination">
            {options.map((o) => (
              <CommandItem
                key={o.id ?? "root"}
                value={`${o.path} ${o.label} ${o.id ?? "root"}`}
                onSelect={() => {
                  if (target) void actions.move(target.kind, target.id, o.id);
                  setTarget(null);
                }}
              >
                <Row
                  icon={o.folder ? <FolderGlyph color={o.folder.color} icon={o.folder.icon} size="xs" /> : <House />}
                  label={o.label}
                  hint={o.path && o.path !== "Workspace" ? o.path : undefined}
                />
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}

/* --------------------------------------------------------------- Shortcuts */

export function ShortcutsDialog() {
  const open = useUi((s) => s.shortcutsOpen);
  const setOpen = useUi((s) => s.setShortcutsOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-[640px]">
        <DialogHeader>
          <DialogTitle className="font-display">Keyboard shortcuts</DialogTitle>
          <DialogDescription>Canvas tool shortcuts (V, R, S, C, P, T) also work inside the editor.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {SHORTCUTS.map((g) => (
            <section key={g.group}>
              <h3 className="mb-1.5 text-[11.5px] font-medium text-muted-foreground">{g.group}</h3>
              <dl className="text-[13px]">
                {g.items.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-4 py-1">
                    <dt>{label}</dt>
                    <dd className="flex shrink-0 gap-0.5">
                      {keys.split(" ").map((k, i) => (
                        <Kbd key={i}>{k}</Kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
