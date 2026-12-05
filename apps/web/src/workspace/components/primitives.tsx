"use client";

/** Small, shared building blocks of the workspace visual language. */
import Link from "next/link";
import { Fragment, type CSSProperties, type ReactNode } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  BookOpen,
  Box,
  Briefcase,
  ChevronRight,
  Compass,
  Database,
  FlaskConical,
  Folder,
  Layers,
  Lightbulb,
  Map as MapIcon,
  Palette,
  PenTool,
  Rocket,
  Sparkle,
  Target,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@sketchdoc/ui/lib/utils";
import type { FolderColor, FolderIcon } from "@sketchdoc/core/contracts";
import { useWorkspace } from "../store";
import { folderPath } from "../tree";
import { folderHref, useWorkspaceActions } from "../actions";
import { useDropTarget } from "../dnd";

/* ------------------------------------------------------------------ Brand */

/** The ihatedraw mark: a sheet with a single confident stroke. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="6" className="fill-accent" />
      <path d="M7 16.2c1.6-.2 2.6-2.3 3.6-4.6 1-2.2 2-4 3.4-3.7 1.6.3.4 3.2 1 4.6.4 1 1.2 1.1 2 .7" fill="none" stroke="white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="7" cy="16.2" r="1.15" fill="white" />
    </svg>
  );
}

/** 34px blue logo tile with the white stroke mark, plus the lowercase wordmark. */
export function LogoTile({ className, withWordmark = true }: { className?: string; withWordmark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[11px] bg-accent">
        <svg viewBox="0 0 24 24" className="size-[22px]" aria-hidden>
          <path
            d="M5 17.2c1.9-.2 3-2.7 4.2-5.4 1.2-2.6 2.4-4.7 4-4.4 1.9.4.5 3.8 1.2 5.4.5 1.2 1.4 1.3 2.4.8"
            fill="none"
            className="stroke-white"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="5" cy="17.2" r="1.3" className="fill-white" />
        </svg>
      </span>
      {withWordmark && <span className="text-[16px] font-semibold tracking-[-0.03em] text-ink">sketchdoc</span>}
    </span>
  );
}

/* ----------------------------------------------------------- Folder glyph */

export const FOLDER_ICON_MAP: Record<FolderIcon, LucideIcon> = {
  folder: Folder,
  layers: Layers,
  compass: Compass,
  lightbulb: Lightbulb,
  rocket: Rocket,
  book: BookOpen,
  box: Box,
  flask: FlaskConical,
  palette: Palette,
  map: MapIcon,
  briefcase: Briefcase,
  target: Target,
  workflow: Workflow,
  database: Database,
  pen: PenTool,
  sparkle: Sparkle,
};

export const toneStyle = (color: FolderColor) => ({ "--tone": `var(--folder-${color})` }) as CSSProperties;

/** A folder's identity: its icon on a soft tile of its colour. */
export function FolderGlyph({
  color,
  icon,
  size = "md",
  className,
}: {
  color: FolderColor;
  icon: FolderIcon;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  className?: string;
}) {
  const Icon = FOLDER_ICON_MAP[icon] ?? Folder;
  const box = { xs: "size-4 rounded-[4px]", sm: "size-5 rounded-[5px]", md: "size-8 rounded-md", lg: "size-10 rounded-lg", xl: "size-14 rounded-xl" }[size];
  const glyph = { xs: "size-2.5", sm: "size-3", md: "size-4", lg: "size-5", xl: "size-7" }[size];
  return (
    <span
      style={toneStyle(color)}
      className={cn("tone grid shrink-0 place-items-center bg-(--tone-soft) text-(--tone-ink) ring-1 ring-(--tone-line) ring-inset", box, className)}
      aria-hidden
    >
      <Icon className={glyph} strokeWidth={2} />
    </span>
  );
}

/* ------------------------------------------------------------ Breadcrumbs */

function CrumbLink({ folderId, children, className }: { folderId: string | null; children: ReactNode; className?: string }) {
  const actions = useWorkspaceActions();
  const { isOver, dropProps } = useDropTarget(folderId, (item, target) => void actions.move(item.kind, item.id, target));
  return (
    <Link
      href={folderHref(folderId)}
      {...dropProps}
      className={cn(
        "truncate rounded-[5px] px-1.5 py-0.5 text-muted-foreground transition-colors outline-none hover:bg-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        isOver && "bg-accent-soft text-accent-hover ring-1 ring-accent/40",
        className,
      )}
    >
      {children}
    </Link>
  );
}

/**
 * Workspace › Folder › Subfolder [› current]. Every ancestor is also a drop
 * target, so items can be dragged "up" the hierarchy.
 */
export function Breadcrumbs({
  folderId,
  current,
  className,
}: {
  folderId: string | null;
  /** Trailing segment (e.g. the drawing title); defaults to the folder itself. */
  current?: ReactNode;
  className?: string;
}) {
  const path = useWorkspace(useShallow((s) => folderPath(s.folders, folderId)));
  const workspaceName = useWorkspace((s) => s.settings.workspaceName);
  const trail = current === undefined ? path.slice(0, -1) : path;
  const last = current === undefined ? path.at(-1) : undefined;
  const atRoot = trail.length === 0 && !last && current === undefined;

  return (
    <nav aria-label="breadcrumb" className={cn("min-w-0", className)}>
      <ol className="flex min-w-0 items-center gap-0.5 text-[13px]">
        <li className="flex shrink-0 items-center">
          {atRoot ? (
            <span aria-current="page" className="px-1.5 font-medium text-foreground">
              {workspaceName}
            </span>
          ) : (
            <CrumbLink folderId={null}>{workspaceName}</CrumbLink>
          )}
        </li>
        {trail.map((f) => (
          <Fragment key={f.id}>
            <li aria-hidden className="shrink-0 text-ink-4">
              <ChevronRight className="size-3.5" />
            </li>
            <li className="flex min-w-0 items-center">
              <CrumbLink folderId={f.id} className="flex min-w-0 items-center gap-1.5">
                <FolderGlyph color={f.color} icon={f.icon} size="xs" />
                <span className="truncate">{f.name}</span>
              </CrumbLink>
            </li>
          </Fragment>
        ))}
        {(last || current !== undefined) && (
          <>
            <li aria-hidden className="shrink-0 text-ink-4">
              <ChevronRight className="size-3.5" />
            </li>
            <li aria-current="page" className="flex min-w-0 items-center gap-1.5 px-1.5 font-medium text-foreground">
              {last ? (
                <>
                  <FolderGlyph color={last.color} icon={last.icon} size="xs" />
                  <span className="truncate">{last.name}</span>
                </>
              ) : (
                current
              )}
            </li>
          </>
        )}
      </ol>
    </nav>
  );
}

/* ------------------------------------------------------------ Empty state */

export function EmptyState({
  art,
  title,
  description,
  children,
  className,
  compact = false,
}: {
  art?: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-lg border border-dashed border-border text-center",
        compact ? "px-6 py-8" : "px-6 py-16",
        className,
      )}
    >
      {art && <div className="mb-4 text-ink-4">{art}</div>}
      <h3 className="font-display text-[15px] font-semibold tracking-tight">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">{description}</p>}
      {children && <div className="mt-5 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}

/** Line-art illustrations for empty states (drawn in the product's own style). */
export function EmptyArt({ kind }: { kind: "board" | "folder" | "star" | "clock" | "trash" | "search" }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg viewBox="0 0 96 64" className="h-16 w-24" aria-hidden>
      <rect x="10" y="8" width="76" height="48" rx="6" {...common} className="text-border" strokeDasharray="3 4" />
      {kind === "board" && (
        <g {...common}>
          <rect x="26" y="20" width="22" height="16" rx="2" />
          <circle cx="64" cy="30" r="8" className="text-accent" stroke="currentColor" />
          <path d="M48 28h8" />
          <path d="M30 44c6-3 14 2 22-1" className="text-accent" stroke="currentColor" />
        </g>
      )}
      {kind === "folder" && (
        <path d="M28 24h12l4 4h24v18a2 2 0 0 1-2 2H30a2 2 0 0 1-2-2z" {...common} />
      )}
      {kind === "star" && <path d="m48 18 4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.3L48 41.6l-9.3 4.9 1.8-10.3-7.5-7.3 10.4-1.5z" {...common} />}
      {kind === "clock" && (
        <g {...common}>
          <circle cx="48" cy="32" r="13" />
          <path d="M48 24v8l5 4" className="text-accent" stroke="currentColor" />
        </g>
      )}
      {kind === "trash" && (
        <g {...common}>
          <path d="M36 24h24M40 24v20a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V24M44 24v-3h8v3" />
        </g>
      )}
      {kind === "search" && (
        <g {...common}>
          <circle cx="45" cy="30" r="9" />
          <path d="m52 37 7 7" className="text-accent" stroke="currentColor" />
        </g>
      )}
    </svg>
  );
}

/* ---------------------------------------------------------------- Section */

export function Section({
  title,
  count,
  action,
  children,
  className,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("animate-rise", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-baseline gap-2 text-[13px] font-semibold text-foreground">
          {title}
          {count !== undefined && <span className="font-normal text-ink-4 tabular-nums">{count}</span>}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SectionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="rounded px-1 text-[12.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
      {children}
    </Link>
  );
}

/* ------------------------------------------------------------------- Time */

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

export function relativeTime(iso: string, now = Date.now()): string {
  const diff = (new Date(iso).getTime() - now) / 1000;
  for (const [unit, secs] of UNITS) {
    if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit);
  }
  return "just now";
}

export const absoluteTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/* -------------------------------------------------------------------- Kbd */

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cn("kbd", className)}>{children}</kbd>;
}

export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
