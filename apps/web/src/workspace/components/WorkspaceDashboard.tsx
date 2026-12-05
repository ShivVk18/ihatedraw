"use client";

import { useState } from "react";
import Link from "next/link";
import { useShallow } from "zustand/react/shallow";
import { FilePlus2, FolderPlus, Import } from "lucide-react";
import { Composer, prettyModelName } from "@outpost/ui/components/composer";
import { Panel } from "@outpost/ui/components/panel";
import { HatchBar } from "@outpost/ui/components/hatch-bar";
import { AgentPill } from "@outpost/ui/components/agent-pill";
import { MonoLabel } from "@outpost/ui/components/mono-label";
import { AI_PROVIDERS, useBYOKStore } from "@/ai/key-store";
import { PENDING_PROMPT_PREFIX } from "../editor/EditorShell";
import { useWorkspace } from "../store";
import { sortFolders } from "../tree";
import { drawingHref, useWorkspaceActions } from "../actions";
import { BoardCard } from "./DrawingCard";
import { FolderCard } from "./FolderCard";
import { LoadGate } from "./Feed";
import { Section, SectionLink, relativeTime } from "./primitives";

const WEEK_MS = 7 * 24 * 3600 * 1000;

const TEMPLATES = [
  {
    slug: "/system-design",
    prompt: "System design for ",
  },
  {
    slug: "/erd-from-prisma",
    prompt: "Entity-relationship diagram from this Prisma schema:\n",
  },
  {
    slug: "/user-flow",
    prompt: "User flow for ",
  },
  {
    slug: "/prd",
    prompt: "Product requirements, broken into components and decisions, for ",
  },
] as const;

function Hero() {
  const actions = useWorkspaceActions();
  const workspaceName = useWorkspace((s) => s.settings.workspaceName);
  const changedThisWeek = useWorkspace(
    (s) => Object.values(s.drawings).filter((d) => d.updatedAt >= new Date(Date.now() - WEEK_MS).toISOString()).length,
  );
  const activeProvider = useBYOKStore((st) => st.activeProvider);
  const model = useBYOKStore((st) => st.models[st.activeProvider]);
  const setModel = useBYOKStore((st) => st.setModel);
  const models = AI_PROVIDERS[activeProvider].models.map((m) => ({ value: m, label: prettyModelName(m) }));
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

  const today = new Date()
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .replace(/,/g, "")
    .toUpperCase();
  const name = workspaceName && workspaceName !== "My Workspace" ? workspaceName : null;

  const generate = async (text: string) => {
    const prompt = text.trim();
    setBusy(true);
    // newDrawing navigates to the board; the editor picks the prompt up once
    // its scene has loaded, so storing it right after creation is safe.
    const drawing = await actions.newDrawing(null);
    setBusy(false);
    if (!drawing) return;
    if (prompt) sessionStorage.setItem(`${PENDING_PROMPT_PREFIX}${drawing.id}`, prompt);
    setDraft("");
  };

  return (
    <section className="mx-auto flex max-w-[760px] flex-col items-center pt-10 pb-14 text-center sm:pt-16 animate-rise">
      <MonoLabel>
        {today} · {changedThisWeek} board{changedThisWeek === 1 ? "" : "s"} changed this week
      </MonoLabel>
      <h1 className="type-display mt-4 text-balance text-ink">What are we shipping{name ? `, ${name}` : " today"}?</h1>
      <Composer
        size="lg"
        className="mt-9 max-w-[720px] text-left"
        value={draft}
        onChange={setDraft}
        onSubmit={(v) => void generate(v)}
        busy={busy}
        placeholder="Describe a system, flow or feature — the agent drafts the board and its spec…"
        inputLabel="Describe what to build"
        models={models}
        model={model}
        onModelChange={(m) => setModel(activeProvider, m)}
        submitLabel="Generate board + spec"
      />
      <ul className="mt-5 flex flex-wrap justify-center gap-2" aria-label="Templates">
        {TEMPLATES.map((t) => (
          <li key={t.slug}>
            <button
              type="button"
              onClick={() => setDraft(t.prompt)}
              className="h-8 rounded-full border border-border bg-panel px-3.5 font-mono text-[12px] text-ink-2 shadow-card transition-[transform,color] duration-150 ease-out hover:-translate-y-px hover:text-ink"
            >
              {t.slug}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecentBoards() {
  const actions = useWorkspaceActions();
  const recent = useWorkspace(
    useShallow((s) =>
      Object.values(s.drawings)
        .sort((a, b) => (b.lastOpenedAt ?? b.updatedAt).localeCompare(a.lastOpenedAt ?? a.updatedAt))
        .slice(0, 6)
        .map((d) => d.id),
    ),
  );

  return (
    <Panel variant="section" className="min-w-0 p-5 sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3 px-1">
        <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">Recent boards</h2>
        <SectionLink href="/recent">View all</SectionLink>
      </div>
      {recent.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 xl:grid-cols-3">
          {recent.map((id) => (
            <BoardCard key={id} id={id} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 rounded-[20px] border border-dashed border-border-strong px-6 py-12 text-center">
          <p className="max-w-sm text-[14px] leading-relaxed text-ink-3">
            No boards yet. Describe one above, or start from a blank canvas.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => void actions.newDrawing(null)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-semibold text-white hover:bg-accent-hover"
            >
              <FilePlus2 className="size-4" strokeWidth={1.75} /> New board
            </button>
            <button
              type="button"
              onClick={() => void actions.newFolder(null, "grid")}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-panel px-4 text-[13px] font-medium text-ink-2 hover:bg-muted"
            >
              <FolderPlus className="size-4" strokeWidth={1.75} /> New project
            </button>
            <button
              type="button"
              onClick={() => void actions.importFiles(null)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-panel px-4 text-[13px] font-medium text-ink-2 hover:bg-muted"
            >
              <Import className="size-4" strokeWidth={1.75} /> Import
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Pipeline() {
  const stats = useWorkspace(
    useShallow((s) => {
      const all = Object.values(s.drawings);
      const since = new Date(Date.now() - WEEK_MS).toISOString();
      return {
        total: all.length,
        withContent: all.filter((d) => d.thumbnailUrl).length,
        thisWeek: all.filter((d) => d.updatedAt >= since).length,
        filed: all.filter((d) => d.folderId).length,
      };
    }),
  );
  const latest = useWorkspace(
    useShallow((s) => {
      const d = Object.values(s.drawings).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      return d ? { id: d.id, title: d.title, updatedAt: d.updatedAt } : null;
    }),
  );

  return (
    <Panel variant="section" className="flex flex-col gap-6 p-6">
      <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">From board to shipped</h2>
      <div className="space-y-5">
        <HatchBar label="Boards with a spec" value={stats.withContent} max={stats.total} />
        <HatchBar label="Edited this week" value={stats.thisWeek} max={stats.total} />
        <HatchBar label="Filed in a project" value={stats.filed} max={stats.total} />
      </div>
      <div className="mt-auto rounded-[20px] bg-ink p-5 text-panel shadow-composer dark:bg-mention">
        <AgentPill className="bg-mention dark:bg-ink" />
        <p className="mt-3 text-[15px] leading-snug font-medium">
          {latest
            ? `“${latest.title}” changed ${relativeTime(latest.updatedAt)}. Open it to review its spec.`
            : "Describe a system above and the agent will draft its first board and spec."}
        </p>
        {latest && (
          <Link
            href={drawingHref(latest.id)}
            className="mt-4 inline-flex h-8 items-center rounded-full bg-accent px-3.5 text-[12.5px] font-semibold text-white transition-colors duration-150 hover:bg-accent-hover"
          >
            Review spec
          </Link>
        )}
      </div>
    </Panel>
  );
}

function PinnedProjects() {
  const pinned = useWorkspace(
    useShallow((s) => sortFolders(Object.values(s.folders).filter((f) => f.isPinned), "name").map((f) => f.id)),
  );
  if (pinned.length === 0) return null;
  return (
    <Section title="Pinned projects" count={pinned.length} action={<SectionLink href="/projects">All projects</SectionLink>} className="mt-10">
      <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
        {pinned.map((id) => (
          <FolderCard key={id} id={id} variant="compact" surface="pinned" />
        ))}
      </div>
    </Section>
  );
}

export function WorkspaceDashboard() {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-page-scroll>
      <div className="mx-auto w-full max-w-[1280px] px-4 pb-20 sm:px-6">
        <LoadGate>
          <Hero />
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <RecentBoards />
            <Pipeline />
          </div>
          <PinnedProjects />
        </LoadGate>
      </div>
    </div>
  );
}
