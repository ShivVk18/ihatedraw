"use client";

import { useShallow } from "zustand/react/shallow";
import { FilePlus2, FolderPlus, Import, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useWorkspace } from "../store";
import { childFolders, drawingsIn, folderSummary, sortDrawings, sortFolders } from "../tree";
import { useWorkspaceActions } from "../actions";
import { DrawingCard, drawingGrid } from "./DrawingCard";
import { FolderCard, folderGrid } from "./FolderCard";
import { ActivityFeed, LoadGate } from "./Feed";
import { EmptyArt, EmptyState, Kbd, Section, SectionLink } from "./primitives";
import { PageBody, PageFrame, PageHeader } from "./WorkspaceLayout";

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return "Working late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

const WEEK_MS = 7 * 24 * 3600 * 1000;

function QuickAction({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-3 rounded-lg bg-surface px-3 py-2.5 text-left shadow-card ring-1 ring-hairline outline-none transition-[box-shadow,transform] duration-200 hover:-translate-y-px hover:shadow-lift focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="grid size-8 place-items-center rounded-md bg-sunken text-muted-foreground transition-colors group-hover:bg-brand-soft group-hover:text-brand-ink [&_svg]:size-4">
        {icon}
      </span>
      <span className="flex-1 text-[13px] font-medium">{label}</span>
      {hint && <Kbd className="max-sm:hidden">{hint}</Kbd>}
    </button>
  );
}

function Welcome() {
  const actions = useWorkspaceActions();
  const stats = useWorkspace(
    useShallow((s) => {
      const since = new Date(Date.now() - WEEK_MS).toISOString();
      const all = Object.values(s.drawings);
      return {
        total: all.length,
        thisWeek: all.filter((d) => d.updatedAt >= since).length,
        folders: Object.keys(s.folders).length,
      };
    }),
  );
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });

  return (
    <div className="mb-12 animate-rise">
      <div className="mb-2 text-[12.5px] text-muted-foreground">{today}</div>
      <h1 className="font-display text-[28px] leading-[1.15] font-semibold tracking-[-0.025em]">{greeting()}</h1>
      <p className="mt-2 text-[14px] text-muted-foreground">
        {stats.total === 0
          ? "Start with a blank canvas or bring in an existing file."
          : `${stats.thisWeek} of your ${stats.total} drawing${stats.total === 1 ? "" : "s"} changed this week, across ${stats.folders} folder${stats.folders === 1 ? "" : "s"}.`}
      </p>
      <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
        <QuickAction icon={<FilePlus2 />} label="New drawing" hint="⌥N" onClick={() => void actions.newDrawing(null)} />
        <QuickAction icon={<FolderPlus />} label="New folder" hint="⌥⇧N" onClick={() => void actions.newFolder(null, "grid")} />
        <QuickAction icon={<Import />} label="Import a file" onClick={() => void actions.importFiles(null)} />
      </div>
    </div>
  );
}

function DashboardContent() {
  const actions = useWorkspaceActions();
  const recent = useWorkspace(
    useShallow((s) =>
      Object.values(s.drawings)
        .filter((d) => d.lastOpenedAt)
        .sort((a, b) => b.lastOpenedAt!.localeCompare(a.lastOpenedAt!))
        .slice(0, 4)
        .map((d) => d.id),
    ),
  );
  const pinned = useWorkspace(
    useShallow((s) =>
      sortFolders(Object.values(s.folders).filter((f) => f.isPinned), "name").map((f) => f.id),
    ),
  );
  const rootFolders = useWorkspace(
    useShallow((s) =>
      sortFolders(childFolders(s.folders, null), "updated", (id) => folderSummary(s.folders, s.drawings, id)).map((f) => f.id),
    ),
  );
  const unfiled = useWorkspace(useShallow((s) => sortDrawings(drawingsIn(s.drawings, null), "updated").map((d) => d.id)));
  const isEmpty = rootFolders.length + unfiled.length === 0;

  if (isEmpty) {
    return (
      <EmptyState
        art={<EmptyArt kind="board" />}
        title="Your workspace is a blank canvas"
        description="Folders hold related drawings together, like a project or a topic. Create one, or start sketching right away."
      >
        <Button variant="brand" size="sm" onClick={() => void actions.newDrawing(null)}>
          <FilePlus2 /> New drawing
        </Button>
        <Button size="sm" variant="outline" onClick={() => void actions.newFolder(null, "grid")}>
          <FolderPlus /> New folder
        </Button>
        <Button size="sm" variant="outline" onClick={() => void actions.importFiles(null)}>
          <Import /> Import
        </Button>
      </EmptyState>
    );
  }

  return (
    <div className="space-y-12">
      {recent.length > 0 && (
        <Section title="Recently opened" action={<SectionLink href="/recent">View all</SectionLink>}>
          {/* Exactly one row at every breakpoint: hide what doesn't fit. */}
          <div className={`${drawingGrid} max-lg:[&>*:nth-child(n+3)]:hidden lg:max-2xl:[&>*:nth-child(n+4)]:hidden`}>
            {recent.map((id) => (
              <DrawingCard key={id} id={id} showLocation surface="recent" />
            ))}
          </div>
        </Section>
      )}

      <Section title="Pinned" count={pinned.length || undefined}>
        {pinned.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
            {pinned.map((id) => (
              <FolderCard key={id} id={id} variant="compact" surface="pinned" />
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-lg border border-dashed border-hairline px-4 py-3.5 text-[13px] text-muted-foreground">
            <Pin className="size-4 shrink-0 text-faint" />
            Pin the folders you’re actively working in. Right-click a folder and choose <span className="font-medium text-foreground">Pin to Home</span>, or press <Kbd>P</Kbd> on one.
          </div>
        )}
      </Section>

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_300px] xl:gap-10">
        <div className="min-w-0 space-y-12">
          {rootFolders.length > 0 && (
            <Section title="Folders" count={rootFolders.length} action={<SectionLink href="/projects">All projects</SectionLink>}>
              <div className={folderGrid.replace("2xl:grid-cols-4", "2xl:grid-cols-3")}>
                {rootFolders.map((id) => (
                  <FolderCard key={id} id={id} />
                ))}
              </div>
            </Section>
          )}
          {unfiled.length > 0 && (
            <Section title="Not in a folder" count={unfiled.length}>
              <div className={drawingGrid.replace("2xl:grid-cols-4", "2xl:grid-cols-3")}>
                {unfiled.map((id) => (
                  <DrawingCard key={id} id={id} />
                ))}
              </div>
            </Section>
          )}
        </div>
        <Section title="Recent activity" className="xl:sticky xl:top-6 xl:self-start">
          <ActivityFeed limit={12} />
        </Section>
      </div>
    </div>
  );
}

export function WorkspaceDashboard() {
  return (
    <PageFrame>
      <PageHeader folderId={null} />
      <PageBody>
        <LoadGate>
          <Welcome />
          <DashboardContent />
        </LoadGate>
      </PageBody>
    </PageFrame>
  );
}
