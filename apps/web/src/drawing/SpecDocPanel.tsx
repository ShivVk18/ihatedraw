"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardCopy, ListChecks, Pencil } from "lucide-react";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { deriveSpec, sectionIdFor, specToMarkdown, specToTickets, type SpecGroup, type SpecSection } from "./spec-doc";
import { MonoLabel } from "@sketchdoc/ui/components/mono-label";
import { StatusChip } from "@sketchdoc/ui/components/status-chip";
import { AgentPill } from "@sketchdoc/ui/components/agent-pill";
import { notify, notifyError } from "@/lib/notifications";
import { cn } from "@sketchdoc/ui/lib/utils";
import { useLabels } from "@sketchdoc/ui/labels";

/* -------------------------------------------------------------- State */

export interface SpecState {
  groups: SpecGroup[];
  sections: Map<string, SpecSection>;
  /** Sections created during this session's latest change (or agent run). */
  fresh: ReadonlySet<string>;
  /** Section linked to the current canvas selection. */
  activeId: string | null;
}

/**
 * Derives the spec from the scene and tracks which sections are new and which
 * one is linked to the selection. Shared by the doc panel and the canvas tags.
 */
export function useSpecState(
  elements: readonly CanvasElement[],
  selectedIds: Record<string, boolean>,
  agentBusy: boolean,
): SpecState {
  const technical = useLabels().technical;
  const groups = useMemo(() => deriveSpec(elements, technical), [elements, technical]);
  const sections = useMemo(() => new Map(groups.flatMap((g) => g.sections.map((s) => [s.id, s] as const))), [groups]);
  const sectionIds = useMemo(() => new Set(sections.keys()), [sections]);

  const firstSelected = Object.keys(selectedIds).find((k) => selectedIds[k]) ?? null;
  const activeId = firstSelected ? sectionIdFor(firstSelected, elements, sectionIds) : null;

  // Track new sections across renders (adjusting state while rendering).
  const [prevGroups, setPrevGroups] = useState(groups);
  const [known, setKnown] = useState<ReadonlySet<string>>(() => new Set(sectionIds));
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const [prevActive, setPrevActive] = useState(activeId);

  if (groups !== prevGroups) {
    setPrevGroups(groups);
    const added = [...sectionIds].filter((id) => !known.has(id));
    if (added.length > 0) {
      setKnown(new Set([...known, ...added]));
      setFresh(agentBusy ? new Set([...fresh, ...added]) : new Set(added));
    } else if ([...fresh].some((id) => !sectionIds.has(id))) {
      setFresh(new Set([...fresh].filter((id) => sectionIds.has(id))));
    }
  }
  if (activeId !== prevActive) {
    setPrevActive(activeId);
    if (activeId && !fresh.has(activeId) && fresh.size > 0) setFresh(new Set());
  }

  return { groups, sections, fresh, activeId };
}

/* -------------------------------------------------------------- Panel */

function relative(iso?: string): string {
  if (!iso) return "just now";
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export interface SpecDocPanelProps {
  title: string;
  updatedAt?: string;
  saving?: boolean;
  spec: SpecState;
  agentBusy: boolean;
  onFocusSection: (id: string) => void;
  onUpdateSectionDoc?: (id: string, docNote: string) => void;
  className?: string;
}

export function SpecDocPanel({ title, updatedAt, saving, spec, agentBusy, onFocusSection, onUpdateSectionDoc, className }: SpecDocPanelProps) {
  const { groups, fresh, activeId } = spec;
  const labels = useLabels();
  const scrollRef = useRef<HTMLDivElement>(null);
  const total = groups.reduce((n, g) => n + g.sections.length, 0);

  // Keep the linked section in view when the canvas selection changes.
  const focusId = activeId ?? [...fresh].at(-1) ?? null;
  useEffect(() => {
    if (!focusId) return;
    const node = scrollRef.current?.querySelector<HTMLElement>(`[data-section="${CSS.escape(focusId)}"]`);
    node?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [focusId]);

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify.success(message);
    } catch (err) {
      notifyError(err, "Couldn’t copy to clipboard");
    }
  };

  const lastFresh = [...fresh].at(-1);

  return (
    <aside aria-label={labels.t("doc.name")} className={cn("flex min-h-0 flex-col overflow-hidden", className)}>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-[30px] pt-[26px] pb-6">
        <div className="flex flex-wrap items-center gap-2">
          <MonoLabel>{labels.t("doc.kicker")}</MonoLabel>
          {fresh.size > 0 && (
            <StatusChip tone="accent" dot={false}>
              +{fresh.size} section{fresh.size === 1 ? "" : "s"}
            </StatusChip>
          )}
        </div>
        <h2 className="mt-3 text-[28px] leading-[1.15] font-semibold tracking-[-0.025em] text-ink text-balance">{title || "Untitled"}</h2>
        <p className="mt-2 font-mono text-[11.5px] text-ink-3">
          You{agentBusy ? ", agent" : ""} · updated {saving || agentBusy ? "just now" : relative(updatedAt)}
        </p>

        {total === 0 ? (
          <div className="mt-8 rounded-[16px] border border-dashed border-border-strong px-5 py-6 text-[14px] leading-relaxed text-ink-3">
            {labels.t("doc.empty")}
          </div>
        ) : (
          <div className="mt-7 space-y-7">
            {groups.map((g) => (
              <section key={g.number} aria-labelledby={`spec-group-${g.number}`}>
                <h3 id={`spec-group-${g.number}`} className="flex items-baseline gap-2.5 text-[16px] font-semibold tracking-[-0.01em] text-ink">
                  <span className="font-mono text-[12px] font-medium text-ink-4">{g.number}</span>
                  {g.title}
                </h3>
                <ol className="mt-2.5 space-y-1">
                  {g.sections.map((s) => (
                    <SpecSectionItem
                      key={s.id}
                      section={s}
                      active={s.id === activeId}
                      fresh={fresh.has(s.id)}
                      typing={agentBusy && s.id === lastFresh}
                      onFocus={() => onFocusSection(s.id)}
                      onUpdateDoc={onUpdateSectionDoc ? (note) => onUpdateSectionDoc(s.id, note) : undefined}
                    />
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-[30px] py-4">
        {labels.docActions.map((action) => {
          const Icon = action.kind === "checklist" ? ListChecks : ClipboardCopy;
          return (
            <button
              key={action.label}
              type="button"
              disabled={total === 0}
              onClick={() =>
                void copy(action.kind === "checklist" ? specToTickets(groups, labels.technical) : specToMarkdown(title, groups), action.done)
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-panel px-3.5 text-[13px] font-medium text-ink-2 transition-colors duration-150 hover:bg-muted hover:text-ink disabled:opacity-50"
            >
              <Icon className="size-4" strokeWidth={1.75} /> {action.label}
            </button>
          );
        })}
      </div>
    </aside>
  );
}

function SpecSectionItem({
  section: s,
  active,
  fresh,
  typing,
  onFocus,
  onUpdateDoc,
}: {
  section: SpecSection;
  active: boolean;
  fresh: boolean;
  typing: boolean;
  onFocus: () => void;
  onUpdateDoc?: (note: string) => void;
}) {
  const highlighted = active || fresh;
  const decision = s.kind === "decision";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.body);

  const commit = () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed !== s.body.trim()) {
      onUpdateDoc?.(trimmed);
    }
  };

  return (
    <li data-section={s.id}>
      <div
        onClick={onFocus}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onFocus();
          }
        }}
        aria-current={active ? "true" : undefined}
        className={cn(
          "group block w-full cursor-pointer rounded-[14px] border px-3.5 py-3 text-left transition-colors duration-150 ease-out",
          highlighted
            ? "border-transparent bg-accent-soft"
            : decision
              ? "border-decision-line bg-decision hover:brightness-[0.99]"
              : "border-transparent hover:bg-subtle",
          fresh && "animate-agent-in",
        )}
      >
        <div className="flex items-baseline gap-2.5">
          <span className={cn("shrink-0 font-mono text-[11.5px] font-medium", highlighted ? "text-accent-hover" : "text-ink-4")}>{s.number}</span>
          <span className="min-w-0 flex-1 text-[15px] leading-snug font-semibold text-ink">{s.title}</span>
          {onUpdateDoc && !editing && (
            <button
              type="button"
              aria-label="Edit doc note"
              onClick={(e) => {
                e.stopPropagation();
                setDraft(s.body);
                setEditing(true);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] text-ink-4 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-panel hover:text-ink focus-visible:opacity-100"
            >
              <Pencil className="size-3" />
              <span>{s.body ? "edit" : "add doc"}</span>
            </button>
          )}
          {fresh ? (
            <span className="shrink-0 font-mono text-[11px] text-accent-hover">← new on canvas</span>
          ) : (
            <span className="shrink-0 font-mono text-[11px] text-ink-4">{s.typeLabel}</span>
          )}
        </div>
        {editing ? (
          <div
            className="mt-2 pl-[34px]"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <textarea
              autoFocus
              rows={2}
              value={draft}
              placeholder="Explain what this box is for…"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  commit();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setEditing(false);
                }
              }}
              className="w-full resize-none rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[13px] leading-relaxed text-ink outline-none focus:border-accent"
            />
          </div>
        ) : (
          (s.body || s.outgoing.length > 0 || s.incoming.length > 0 || typing) && (
            <div className="mt-1.5 space-y-1 pl-[34px] text-[14px] leading-relaxed text-ink-2">
              {s.body && <p>{s.body}</p>}
              {s.outgoing.length > 0 && (
                <p className="text-ink-3">
                  Calls <span className="text-ink-2">{s.outgoing.join(", ")}</span>.
                </p>
              )}
              {s.incoming.length > 0 && (
                <p className="text-ink-3">
                  Called by <span className="text-ink-2">{s.incoming.join(", ")}</span>.
                </p>
              )}
              {typing && (
                <span className="inline-flex items-center gap-2">
                  <AgentPill status="writing…" />
                  <span aria-hidden className="inline-block h-4 w-[2px] translate-y-[2px] animate-caret bg-accent" />
                </span>
              )}
            </div>
          )
        )}
      </div>
    </li>
  );
}

/* ------------------------------------------------- Canvas section tags */

/**
 * Mono labels floating just above linked canvas cards: type on the left,
 * "§1.2" on the right. Accent when the card is selected or agent-created.
 */
export function CanvasSectionTags({
  elements,
  spec,
  viewport,
}: {
  elements: readonly CanvasElement[];
  spec: SpecState;
  viewport: { scrollX: number; scrollY: number; zoom: number };
}) {
  const { zoom, scrollX, scrollY } = viewport;
  if (zoom < 0.45) return null;
  const byId = new Map(elements.map((el) => [el.id, el]));
  // Card id → its mono type-tag text (AI diagram cards), for row alignment.
  const typeTagOf = new Map<string, CanvasElement>();
  for (const el of elements) {
    if (!el.isDeleted && el.type === "text" && el.containerId && el.customData?.role === "type") {
      typeTagOf.set(el.containerId, el);
    }
  }
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
      {[...spec.sections.values()].map((s) => {
        if (s.kind === "note") return null;
        const el = byId.get(s.id);
        if (!el || el.isDeleted || el.angle) return null;
        const left = (el.x + scrollX) * zoom;
        const top = (el.y + scrollY) * zoom;
        const width = el.width * zoom;
        if (width < 64) return null;
        const on = s.id === spec.activeId || spec.fresh.has(s.id);
        // AI diagram cards: the number sits inside the card, right-aligned on
        // the same row as the card's own type tag, and scales with the zoom.
        if (el.customData?.role === "node") {
          const tag = typeTagOf.get(el.id);
          const rowY = tag ? tag.y : el.y + 10;
          const rowH = tag ? tag.height : 14;
          const fontSize = (tag?.fontSize ?? 11.5) * zoom;
          return (
            <div
              key={s.id}
              style={{
                transform: `translate3d(${left}px, ${(rowY + scrollY) * zoom}px, 0)`,
                width,
                height: rowH * zoom,
                paddingRight: 16 * zoom,
                fontSize,
                lineHeight: `${rowH * zoom}px`,
              }}
              className={cn(
                "absolute top-0 left-0 flex items-center justify-end font-mono",
                on ? "text-accent-hover" : "text-ink-4",
              )}
            >
              §{s.number}
            </div>
          );
        }
        return (
          <div
            key={s.id}
            style={{ transform: `translate3d(${left}px, ${top - 22}px, 0)`, width }}
            className="absolute top-0 left-0 flex items-center justify-between gap-2 px-1 font-mono text-[11px] leading-4"
          >
            <span className={cn("flex min-w-0 items-center gap-1.5 truncate", on ? "text-accent-hover" : "text-ink-4")}>
              {spec.fresh.has(s.id) && <span className="hatch inline-block h-3 w-5 shrink-0 rounded-[3px]" />}
              {s.typeLabel}
            </span>
            <span className={cn("shrink-0", on ? "text-accent-hover" : "text-ink-4")}>§{s.number}</span>
          </div>
        );
      })}
    </div>
  );
}
