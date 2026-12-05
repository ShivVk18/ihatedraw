"use client";

import { useState } from "react";
import Link from "next/link";
import { useShallow } from "zustand/react/shallow";
import { FilePlus2, FolderPlus, Import } from "lucide-react";
import { Composer, prettyModelName } from "@sketchdoc/ui/components/composer";
import { Panel } from "@sketchdoc/ui/components/panel";
import { HatchBar } from "@sketchdoc/ui/components/hatch-bar";
import { AgentPill } from "@sketchdoc/ui/components/agent-pill";
import { MonoLabel } from "@sketchdoc/ui/components/mono-label";
import { AI_PROVIDERS, useBYOKStore } from "@/ai/key-store";
import { useLabels } from "@sketchdoc/ui/labels";
import { useProfile } from "@/features/profile/store";
import { suggestionsFor } from "@/features/profile/fields";
import { PENDING_PROMPT_PREFIX } from "../editor/EditorShell";
import { useWorkspace } from "../store";
import { sortFolders } from "../tree";
import { drawingHref, useWorkspaceActions } from "../actions";
import { BoardCard } from "./DrawingCard";
import { FolderCard } from "./FolderCard";
import { LoadGate } from "./Feed";
import { Section, SectionLink, relativeTime } from "./primitives";

const WEEK_MS = 7 * 24 * 3600 * 1000;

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
  const labels = useLabels();
  const profile = useProfile((st) => st.profile);
  const chips = suggestionsFor(profile.field, labels.mode);

  const today = new Date()
    .toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    .replace(/,/g, "")
    .toUpperCase();
  const name = profile.displayName || (workspaceName && workspaceName !== "My Workspace" ? workspaceName : null);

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
      <h1 className="type-display mt-4 text-balance text-ink">
        {name ? labels.t("dashboard.headline", { name }) : labels.t("dashboard.headlineNoName")}
      </h1>
      <Composer
        size="lg"
        className="mt-9 max-w-[720px] text-left"
        value={draft}
        onChange={setDraft}
        onSubmit={(v) => void generate(v)}
        busy={busy}
        placeholder={labels.t("composer.placeholder.dashboard")}
        inputLabel="Make a board: paste notes or describe what you need"
        models={models}
        model={model}
        onModelChange={(m) => setModel(activeProvider, m)}
        submitLabel={labels.t("composer.submit.dashboard")}
      />
      <ul
        className="mt-5 flex w-full gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:flex-wrap sm:justify-center"
        aria-label="Suggestions"
      >
        {chips.map((t) => (
          <li key={t.slug}>
            <button
              type="button"
              onClick={() => setDraft(t.prompt)}
              className="h-8 shrink-0 whitespace-nowrap rounded-full border border-border bg-panel px-3.5 font-mono text-[12px] text-ink-2 shadow-card transition-[transform,color] duration-150 ease-out hover:-translate-y-px hover:text-ink"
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
            No boards yet. Paste your notes above, or start from a blank board.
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

const DAY_MS = 24 * 3600 * 1000;

/** Progress panel that follows the mode (§4): Team/Tech "From board to shipped", Study "Revision streak", else "Recently finished". */
function Progress() {
  const labels = useLabels();
  const stats = useWorkspace(
    useShallow((s) => {
      const all = Object.values(s.drawings);
      const since = new Date(Date.now() - WEEK_MS).toISOString();
      const days = new Set(all.map((d) => d.updatedAt.slice(0, 10)));
      let streak = 0;
      for (let t = Date.now(); days.has(new Date(t).toISOString().slice(0, 10)); t -= DAY_MS) streak++;
      return {
        total: all.length,
        withContent: all.filter((d) => d.thumbnailUrl).length,
        thisWeek: all.filter((d) => d.updatedAt >= since).length,
        filed: all.filter((d) => d.folderId).length,
        streak,
      };
    }),
  );
  const recentIds = useWorkspace(
    useShallow((s) =>
      Object.values(s.drawings)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, 3)
        .map((d) => d.id),
    ),
  );
  const drawings = useWorkspace((s) => s.drawings);
  const recent = recentIds.flatMap((id) => (drawings[id] ? [drawings[id]] : []));
  const latest = recent[0] ?? null;
  const shipping = labels.mode === "team" || labels.mode === "tech";

  return (
    <Panel variant="section" className="flex flex-col gap-6 p-6">
      <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-ink">{labels.t("dashboard.progressTitle")}</h2>
      {shipping ? (
        <div className="space-y-5">
          <HatchBar label={`Boards with a ${labels.t("doc.name").toLowerCase()}`} value={stats.withContent} max={stats.total} />
          <HatchBar label="Edited this week" value={stats.thisWeek} max={stats.total} />
          <HatchBar label="Filed in a project" value={stats.filed} max={stats.total} />
        </div>
      ) : labels.mode === "study" ? (
        <div className="space-y-5">
          <p className="text-[14px] text-ink-2">
            <span className="text-[28px] font-semibold tracking-[-0.02em] text-ink tabular-nums">{stats.streak}</span>{" "}
            day{stats.streak === 1 ? "" : "s"} in a row
          </p>
          <HatchBar label="Boards studied this week" value={stats.thisWeek} max={Math.max(stats.total, 1)} />
        </div>
      ) : recent.length > 0 ? (
        <ul className="space-y-2">
          {recent.map((d) => (
            <li key={d.id}>
              <Link href={drawingHref(d.id)} className="flex items-baseline justify-between gap-3 rounded-[12px] px-2 py-1.5 hover:bg-panel">
                <span className="truncate text-[14px] font-medium text-ink">{d.title}</span>
                <span className="shrink-0 font-mono text-[11px] text-ink-3">{relativeTime(d.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-ink-3">Boards you finish show up here.</p>
      )}
      <div className="mt-auto rounded-[20px] bg-ink p-5 text-panel shadow-composer dark:bg-mention">
        <AgentPill className="bg-mention dark:bg-ink" />
        <p className="mt-3 text-[15px] leading-snug font-medium">
          {latest
            ? labels.t("dashboard.agentChanged", { title: latest.title, when: relativeTime(latest.updatedAt) })
            : labels.t("dashboard.agentEmpty")}
        </p>
        {latest && (
          <Link
            href={drawingHref(latest.id)}
            className="mt-4 inline-flex h-8 items-center rounded-full bg-accent px-3.5 text-[12.5px] font-semibold text-white transition-colors duration-150 hover:bg-accent-hover"
          >
            {labels.t("dashboard.review")}
          </Link>
        )}
      </div>
    </Panel>
  );
}

const ROLE_LABEL = { OWNER: "owner", EDITOR: "can edit", COMMENTER: "can comment", VIEWER: "can view" } as const;

function SharedWithMe() {
  const shared = useWorkspace((s) => s.sharedWithMe);
  if (shared.length === 0) return null;
  return (
    <Section title="Shared with you" count={shared.length} className="mt-10">
      <ul className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-3">
        {shared.map((d) => (
          <li key={d.id}>
            <Link
              href={drawingHref(d.id)}
              className="flex items-center justify-between gap-3 rounded-[16px] border border-border bg-panel px-4 py-3 shadow-card transition-transform duration-150 hover:-translate-y-px"
            >
              <span className="min-w-0 truncate text-[14.5px] font-semibold text-ink">{d.title}</span>
              <span className="shrink-0 font-mono text-[11px] text-ink-3">{ROLE_LABEL[d.role]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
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
            <Progress />
          </div>
          <SharedWithMe />
          <PinnedProjects />
        </LoadGate>
      </div>
    </div>
  );
}
