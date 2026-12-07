"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useShallow } from "zustand/react/shallow";
import { useTheme } from "next-themes";
import { FolderPlus, Monitor, Moon, RotateCcw, Sun, Trash2 } from "lucide-react";
import { Button } from "@sketchdoc/ui/components/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@sketchdoc/ui/components/alert-dialog";
import { cn } from "@sketchdoc/ui/lib/utils";
import { useWorkspace } from "../store";
import { useUi } from "../ui-store";
import { childFolders, countLabel, folderSummary, locationLabel, sortDrawings, sortFolders } from "../tree";
import { folderHref, useWorkspaceActions } from "../actions";
import { Thumbnail } from "./DrawingCard";
import { FolderCard, folderGrid } from "./FolderCard";
import { ActivityFeed, LoadGate } from "./Feed";
import { DrawingGallery, GalleryToolbar } from "./FolderPage";
import { EditableText } from "./FolderAppearance";
import { SHORTCUTS } from "./CommandPalette";
import { EmptyArt, EmptyState, FolderGlyph, Kbd, Section, absoluteTime, relativeTime } from "./primitives";
import { PageBody, PageFrame, PageHeader, PageTitle } from "./WorkspaceLayout";
import { ProfileSettings } from "@/features/profile/ProfileSettings";
import { useComposer } from "@/features/composer/store";

function Crumb({ children }: { children: React.ReactNode }) {
  return (
    <nav aria-label="breadcrumb" className="px-1.5 text-[13px] font-medium">
      {children}
    </nav>
  );
}

/* ------------------------------------------------------------ All projects */

export function ProjectsPage() {
  const sort = useUi((s) => s.sort);
  const actions = useWorkspaceActions();
  const folders = useWorkspace((s) => s.folders);
  const drawings = useWorkspace((s) => s.drawings);
  const roots = useMemo(
    () => sortFolders(childFolders(folders, null), sort, (id) => folderSummary(folders, drawings, id)).map((f) => f.id),
    [folders, drawings, sort],
  );
  const all = useMemo(
    () =>
      Object.values(folders)
        .map((f) => ({ f, s: folderSummary(folders, drawings, f.id), path: locationLabel(folders, f.parentId) }))
        .sort((a, b) => `${a.path}/${a.f.name}`.localeCompare(`${b.path}/${b.f.name}`, undefined, { numeric: true })),
    [folders, drawings],
  );

  return (
    <PageFrame>
      <PageHeader folderId={null} crumbs={<Crumb>All projects</Crumb>} />
      <PageBody>
        <LoadGate>
          <PageTitle title="All projects" description="Every folder in your workspace. Top-level folders are your project spaces.">
            <Button variant="outline" size="sm" onClick={() => void actions.newFolder(null, "grid")}>
              <FolderPlus /> New folder
            </Button>
          </PageTitle>
          {roots.length === 0 ? (
            <EmptyState art={<EmptyArt kind="folder" />} title="No projects yet" description="Create a folder for each project, client or topic you sketch for.">
              <Button variant="brand" size="sm" onClick={() => void actions.newFolder(null, "grid")}>
                <FolderPlus /> New folder
              </Button>
            </EmptyState>
          ) : (
            <div className="space-y-12">
              <Section title="Project spaces" count={roots.length}>
                <div className={folderGrid}>
                  {roots.map((id) => (
                    <FolderCard key={id} id={id} />
                  ))}
                </div>
              </Section>
              <Section title="Every folder" count={all.length}>
                <div className="overflow-hidden rounded-lg bg-panel ring-1 ring-border">
                  <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-4 border-b border-border px-4 py-2 text-[11.5px] font-medium text-muted-foreground sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_140px_120px]">
                    <span>Name</span>
                    <span className="max-sm:hidden">Location</span>
                    <span className="max-sm:hidden">Contents</span>
                    <span className="text-right">Updated</span>
                  </div>
                  {all.map(({ f, s, path }) => (
                    <Link
                      key={f.id}
                      href={folderHref(f.id)}
                      className="grid grid-cols-[minmax(0,1fr)_120px] items-center gap-4 border-b border-border px-4 py-2 text-[13px] outline-none transition-colors last:border-0 hover:bg-hover focus-visible:bg-hover sm:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_140px_120px]"
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <FolderGlyph color={f.color} icon={f.icon} size="sm" />
                        <span className="truncate font-medium">{f.name}</span>
                      </span>
                      <span className="truncate text-muted-foreground max-sm:hidden">{path}</span>
                      <span className="text-muted-foreground tabular-nums max-sm:hidden">{countLabel(s.drawingCount)}</span>
                      <span className="text-right text-muted-foreground">{s.lastModified ? relativeTime(s.lastModified) : "—"}</span>
                    </Link>
                  ))}
                </div>
              </Section>
            </div>
          )}
        </LoadGate>
      </PageBody>
    </PageFrame>
  );
}

/* ------------------------------------------------------------------ Recent */

function bucket(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = d.getTime();
  if (t >= startOfToday) return "Today";
  if (t >= startOfToday - 86400000) return "Yesterday";
  if (t >= startOfToday - 6 * 86400000) return "Earlier this week";
  if (t >= startOfToday - 29 * 86400000) return "This month";
  return "Older";
}

export function RecentPage() {
  const groups = useWorkspace(
    useShallow((s) => {
      const list = Object.values(s.drawings)
        .map((d) => ({ id: d.id, at: d.lastOpenedAt && d.lastOpenedAt > d.updatedAt ? d.lastOpenedAt : d.updatedAt }))
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 60);
      return list.map((x) => `${bucket(x.at)}|${x.id}`);
    }),
  );
  const grouped = useMemo(() => {
    const out: { label: string; ids: string[] }[] = [];
    for (const entry of groups) {
      const [label, id] = entry.split("|");
      const last = out.at(-1);
      if (last?.label === label) last.ids.push(id);
      else out.push({ label, ids: [id] });
    }
    return out;
  }, [groups]);

  return (
    <PageFrame>
      <PageHeader folderId={null} crumbs={<Crumb>Recent</Crumb>} />
      <PageBody>
        <LoadGate>
          <PageTitle title="Recent" description="Drawings you opened or changed, newest first." />
          {grouped.length === 0 ? (
            <EmptyState art={<EmptyArt kind="clock" />} title="Nothing recent" description="Drawings you open or edit will gather here." />
          ) : (
            <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-10">
              <div className="min-w-0 space-y-10">
                {grouped.map((g) => (
                  <Section key={g.label} title={g.label} count={g.ids.length}>
                    <DrawingGallery ids={g.ids} showLocation />
                  </Section>
                ))}
              </div>
              <Section title="Activity" className="xl:sticky xl:top-6 xl:self-start">
                <ActivityFeed limit={20} />
              </Section>
            </div>
          )}
        </LoadGate>
      </PageBody>
    </PageFrame>
  );
}

/* --------------------------------------------------------------- Favorites */

export function FavoritesPage() {
  const sort = useUi((s) => s.sort);
  const [query, setQuery] = useState("");
  const all = useWorkspace(useShallow((s) => sortDrawings(Object.values(s.drawings).filter((d) => d.isFavorite), sort).map((d) => `${d.id}|${d.title}`)));
  const ids = all.filter((x) => !query || x.split("|")[1].toLowerCase().includes(query.toLowerCase())).map((x) => x.split("|")[0]);

  return (
    <PageFrame>
      <PageHeader folderId={null} crumbs={<Crumb>Favorites</Crumb>} />
      <PageBody>
        <LoadGate>
          <PageTitle title="Favorites" description="Starred drawings, wherever they live." />
          {all.length === 0 ? (
            <EmptyState
              art={<EmptyArt kind="star" />}
              title="No favorites yet"
              description={
                <>
                  Star a drawing from its card, its menu or the editor — or focus a card and press <Kbd>S</Kbd>.
                </>
              }
            />
          ) : (
            <>
              <GalleryToolbar query={query} onQuery={setQuery} favoritesOnly={false} onFavoritesOnly={() => undefined} />
              {ids.length === 0 ? (
                <EmptyState compact art={<EmptyArt kind="search" />} title="No matches" description={`No favorite matches “${query}”.`} />
              ) : (
                <DrawingGallery ids={ids} showLocation />
              )}
            </>
          )}
        </LoadGate>
      </PageBody>
    </PageFrame>
  );
}

/* ------------------------------------------------------------------- Trash */

type PendingDelete = { kind: "folder" | "drawing"; id: string; name: string; detail?: string } | "all" | null;

export function TrashPage() {
  const trash = useWorkspace((s) => s.trash);
  const folders = useWorkspace((s) => s.folders);
  const actions = useWorkspaceActions();
  const [pending, setPending] = useState<PendingDelete>(null);

  const rows = useMemo(
    () =>
      [
        ...trash.folders.map((f) => ({
          kind: "folder" as const,
          id: f.id,
          name: f.name,
          deletedAt: f.deletedAt,
          origin: f.parentId,
          detail: countLabel(f.drawingCount, f.folderCount),
          folder: f,
          thumb: null as string | null,
        })),
        ...trash.drawings.map((d) => ({
          kind: "drawing" as const,
          id: d.id,
          name: d.title,
          deletedAt: d.deletedAt,
          origin: d.folderId,
          detail: undefined,
          folder: null,
          thumb: d.thumbnailUrl,
        })),
      ].sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)),
    [trash],
  );
  const count = rows.length;

  return (
    <PageFrame>
      <PageHeader folderId={null} crumbs={<Crumb>Trash</Crumb>} />
      <PageBody>
        <LoadGate>
          <PageTitle title="Trash" description="Items stay here until you delete them or empty the trash. Folders keep everything inside them.">
            {count > 0 && (
              <Button variant="destructive" size="sm" onClick={() => setPending("all")}>
                <Trash2 /> Empty trash
              </Button>
            )}
          </PageTitle>
          {count === 0 ? (
            <EmptyState
              art={<EmptyArt kind="trash" />}
              title="Trash is empty"
              description="Anything you move to the trash can be restored from here. Tip: drag a card onto Trash in the sidebar."
            />
          ) : (
            <div className="overflow-hidden rounded-lg bg-panel ring-1 ring-border">
              {rows.map((r) => (
                <div key={`${r.kind}:${r.id}`} className="group flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-0 sm:px-4">
                  {r.folder ? (
                    <FolderGlyph color={r.folder.color} icon={r.folder.icon} size="lg" />
                  ) : (
                    <Thumbnail url={r.thumb} padded={false} className="h-10 w-14 shrink-0 rounded-[5px] ring-1 ring-border [&_span]:hidden" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium">{r.name}</div>
                    <div className="truncate text-[12px] text-muted-foreground">
                      {r.detail ? `${r.detail} · ` : ""}
                      was in {r.origin && folders[r.origin] ? folders[r.origin].name : r.origin ? "a deleted folder" : "Workspace"}
                      {" · "}
                      <span title={absoluteTime(r.deletedAt)}>trashed {relativeTime(r.deletedAt)}</span>
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => void actions.restore(r.kind, r.id)}>
                    <RotateCcw /> Restore
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete “${r.name}” permanently`}
                    className="hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setPending({ kind: r.kind, id: r.id, name: r.name, detail: r.detail })}
                  >
                    <Trash2 />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </LoadGate>
      </PageBody>

      <AlertDialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pending === "all" ? `Permanently delete ${count} item${count === 1 ? "" : "s"}?` : `Delete “${pending?.name}” forever?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pending === "all"
                ? "Everything in the trash, including the contents of trashed folders, will be gone for good."
                : pending?.detail
                  ? `This folder and everything inside it (${pending.detail}) will be gone for good.`
                  : "This drawing and its images will be gone for good."}{" "}
              This can’t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (pending === "all") void actions.emptyTrash();
                else if (pending) void actions.deleteForever(pending.kind, pending.id);
                setPending(null);
              }}
            >
              {pending === "all" ? "Empty trash" : "Delete forever"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageFrame>
  );
}

/* ---------------------------------------------------------------- Settings */

function SettingsRow({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-b border-border py-5 last:border-0 sm:flex-row sm:items-start sm:gap-8">
      <div className="sm:w-56 sm:shrink-0">
        <div className="text-[13.5px] font-medium">{title}</div>
        {description && <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function PipSetting() {
  const showPip = useComposer((s) => s.prefs.showPip);
  const loaded = useComposer((s) => s.prefsLoaded);
  const updatePrefs = useComposer((s) => s.updatePrefs);
  useEffect(() => {
    void useComposer.getState().loadPrefs();
  }, []);
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 text-[13.5px]">
      <span>Show Pip while generating</span>
      <input
        type="checkbox"
        role="switch"
        checked={showPip}
        disabled={!loaded}
        onChange={(e) => updatePrefs({ showPip: e.target.checked })}
        className="size-4 accent-[var(--accent)]"
      />
    </label>
  );
}

export function SettingsPage() {
  const name = useWorkspace((s) => s.settings.workspaceName);
  const counts = useWorkspace(
    useShallow((s) => ({ folders: Object.keys(s.folders).length, drawings: Object.keys(s.drawings).length, trash: s.trash.folders.length + s.trash.drawings.length })),
  );
  const actions = useWorkspaceActions();
  const { theme, setTheme } = useTheme();

  return (
    <PageFrame>
      <PageHeader folderId={null} crumbs={<Crumb>Settings</Crumb>} />
      <PageBody className="max-w-[820px]">
        <LoadGate>
          <PageTitle title="Settings" description="Preferences for this workspace and this browser." />
          <ProfileSettings />
          <div className="rounded-lg bg-panel px-5 ring-1 ring-border">
            <SettingsRow title="Workspace name" description="Shown in the sidebar and breadcrumbs.">
              <EditableText
                label="Workspace name"
                value={name}
                placeholder="My Workspace"
                onCommit={(v) => void actions.renameWorkspace(v)}
                className="h-9 text-[14px] font-medium ring-1 ring-border"
              />
            </SettingsRow>
            <SettingsRow title="Appearance" description="Boards follow this too.">
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Theme">
                {[
                  { value: "light", label: "Light", icon: Sun },
                  { value: "dark", label: "Dark", icon: Moon },
                  { value: "system", label: "System", icon: Monitor },
                ].map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={(theme ?? "system") === value}
                    onClick={() => setTheme(value)}
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-lg px-3 py-3 text-[12.5px] text-muted-foreground ring-1 ring-border outline-none transition-colors hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                      (theme ?? "system") === value && "bg-accent-soft text-accent-hover ring-accent/40 hover:bg-accent-soft hover:text-accent-hover",
                    )}
                  >
                    <Icon className="size-4" /> {label}
                  </button>
                ))}
              </div>
            </SettingsRow>
            <SettingsRow title="AI drawing" description="Pip draws your diagram card by card. Off shows a progress line instead.">
              <PipSetting />
            </SettingsRow>
            <SettingsRow title="Your data" description="Boards are saved to the server; images and covers are stored beside them.">
              <dl className="grid grid-cols-3 gap-2 text-center">
                {[
                  ["Boards", counts.drawings],
                  ["Folders", counts.folders],
                  ["In trash", counts.trash],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-lg bg-muted px-3 py-3">
                    <dd className="font-display text-[20px] font-semibold tabular-nums">{v}</dd>
                    <dt className="text-[12px] text-muted-foreground">{k}</dt>
                  </div>
                ))}
              </dl>
            </SettingsRow>
            <SettingsRow title="Keyboard shortcuts" description="Canvas tool shortcuts (V, R, S, C, P, T) also work inside the editor.">
              <dl className="divide-y divide-border text-[13px]">
                {SHORTCUTS.flatMap((g) => g.items).map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-4 py-1.5">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd className="flex gap-1">
                      {keys.split(" ").map((k, i) => (
                        <Kbd key={i}>{k}</Kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </SettingsRow>
          </div>
        </LoadGate>
      </PageBody>
    </PageFrame>
  );
}
