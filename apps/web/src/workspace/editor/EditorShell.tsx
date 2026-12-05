"use client";

/**
 * Editor screen: a document-style shell (back, breadcrumbs, editable title,
 * save state, share/export) around the independent drawing engine. The shell
 * never reaches into the canvas; it talks to DrawingEditor through props and
 * its imperative handle.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  CloudOff,
  Copy,
  Download,
  FileJson,
  FolderInput,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Moon,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  RotateCcw,
  Share2,
  Star,
  Sun,
  Trash2,
} from "lucide-react";
import { Button } from "@outpost/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@outpost/ui/components/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@outpost/ui/components/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@outpost/ui/components/tooltip";
import { SegmentedControl } from "@outpost/ui/components/segmented-control";
import { StatusChip } from "@outpost/ui/components/status-chip";
import { Avatar } from "@outpost/ui/components/agent-pill";
import { cn } from "@outpost/ui/lib/utils";
import { ApiError, api, type BoardRole } from "@/lib/api-client";
import { notify, notifyError } from "@/lib/notifications";
import { NAME_MAX, type DrawingDTO } from "@outpost/core/contracts";
import type { BinaryFileData } from "@outpost/core/canvas-types";
import { DrawingEditor, type BoardView, type CanvasMode, type DrawingEditorHandle } from "@/drawing/DrawingEditor";
import { ShareDialog } from "@outpost/canvas-kit/collab/ShareDialog";
import { loadFiles } from "@/drawing/files";
import type { SaveStatus } from "@/drawing/save-queue";
import { getLocalDrawing, saveLocalDrawing } from "@/local/persistence";
import type { AwarenessPeer } from "@outpost/canvas-kit/collab/yjs-room";
import { useWorkspace } from "../store";
import { useUi } from "../ui-store";
import { folderHref, useWorkspaceActions } from "../actions";
import { EmptyArt, EmptyState, Kbd, LogoTile, relativeTime } from "../components/primitives";
import { LabelsProvider, useLabels, type BoardMode, type Labels } from "@outpost/ui/labels";
import { resolveMode, useProfile } from "@/features/profile/store";

/** sessionStorage key prefix for a prompt handed over from the Home composer. */
export const PENDING_PROMPT_PREFIX = "outpost:pending-prompt:";

type LoadResult =
  | { state: "loading" }
  | { state: "error"; notFound: boolean; message: string }
  | { state: "ready"; drawing: DrawingDTO; files: BinaryFileData[] };

/* ------------------------------------------------------------ Save state */

function SaveIndicator({ status, updatedAt, onRetry }: { status: SaveStatus; updatedAt?: string; onRetry: () => void; compact?: boolean }) {
  switch (status) {
    case "saved":
      return (
        <StatusChip tone="synced" role="status" title={updatedAt ? `Last saved ${relativeTime(updatedAt)}` : undefined}>
          synced
        </StatusChip>
      );
    case "dirty":
      return (
        <StatusChip tone="changed" role="status">
          unsaved
        </StatusChip>
      );
    case "saving":
      return (
        <StatusChip tone="changed" role="status" dot={false}>
          <Loader2 className="size-3 animate-spin" /> saving
        </StatusChip>
      );
    case "error":
      return (
        <button type="button" onClick={onRetry} role="status" className="rounded-full">
          <StatusChip tone="error" dot={false}>
            <CloudOff className="size-3" /> save failed · retry
          </StatusChip>
        </button>
      );
    case "conflict":
      return (
        <StatusChip tone="error" role="status" dot={false}>
          <AlertTriangle className="size-3" /> conflict
        </StatusChip>
      );
  }
}

function viewOptions(labels: Labels): readonly { value: BoardView; label: string }[] {
  return [
    { value: "canvas", label: labels.t("view.canvas") },
    { value: "split", label: labels.t("view.split") },
    { value: "doc", label: labels.t("view.doc") },
  ];
}

/* ------------------------------------------------------------------ Title */

function TitleEditor({ value, onCommit, onCancel }: { value: string; onCommit: (v: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(value);
  const done = useRef(false);
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit && draft.trim() && draft.trim() !== value) onCommit(draft.trim());
    else onCancel();
  };
  return (
    <input
      autoFocus
      aria-label="New name"
      value={draft}
      maxLength={NAME_MAX}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      style={{ width: `${Math.min(Math.max(draft.length, 8) + 2, 48)}ch` }}
      className="h-7 max-w-[40vw] rounded-[8px] bg-panel px-1.5 font-mono text-[12.5px] text-ink outline-none ring-2 ring-accent"
    />
  );
}

/* ------------------------------------------------------------------ Shell */

/** Board mode: the board's own mode once C's DrawingDTO carries it, else the profile's. */
export function EditorShell({ drawingId }: { drawingId: string }) {
  const profile = useProfile((s) => s.profile);
  const [boardMode, setBoardMode] = useState<BoardMode | null>(null);
  const mode = resolveMode(profile, boardMode);
  return (
    <LabelsProvider mode={mode} technical={profile.technicalWords}>
      <EditorShellInner drawingId={drawingId} onBoardMode={setBoardMode} />
    </LabelsProvider>
  );
}

function EditorShellInner({ drawingId, onBoardMode }: { drawingId: string; onBoardMode: (mode: BoardMode | null) => void }) {
  const labels = useLabels();
  const [reloadToken, setReloadToken] = useState(0);
  const loadKey = `${drawingId}:${reloadToken}`;
  const [result, setResult] = useState<{ key: string; value: LoadResult } | null>(null);
  const load: LoadResult = result?.key === loadKey ? result.value : { state: "loading" };
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [renaming, setRenaming] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const canvasMode: CanvasMode = "canvas";
  const [view, setView] = useState<BoardView>("split");
  const [shareOpen, setShareOpen] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | undefined>(undefined);
  const [peers, setPeers] = useState<AwarenessPeer[]>([]);
  const [inTrash, setInTrash] = useState(false);
  const [role, setRole] = useState<BoardRole>("OWNER");
  const [shareToken, setShareToken] = useState<string | null>(null);
  const readOnly = role === "VIEWER" || role === "COMMENTER";
  const editorRef = useRef<DrawingEditorHandle>(null);
  const { resolvedTheme, setTheme } = useTheme();
  const actions = useWorkspaceActions();
  const pathname = usePathname();
  const meta = useWorkspace((s) => s.drawings[drawingId]);
  const patchDrawing = useWorkspace((s) => s.patchDrawing);
  const workspaceName = useWorkspace((s) => s.settings.workspaceName);
  const { setMoveTarget } = useUi.getState();

  // Load scene + binary files.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let value: LoadResult;
      try {
        // Opened from a share link: refresh this device's grant first (C's join route).
        const invite = new URLSearchParams(window.location.search).get("invite");
        if (invite) {
          setShareToken(invite);
          await api.joinDrawing(drawingId, invite).catch(() => null);
        }
        const drawing = await api.getDrawing(drawingId);
        // TODO(agent/infra merge): DrawingDTO.role is typed in core.
        setRole((drawing as { role?: BoardRole }).role ?? "OWNER");
        const files = await loadFiles(drawingId, drawing.fileIds);
        const local = await getLocalDrawing(drawingId).catch(() => undefined);
        const mergedDrawing =
          local && local.dirty && local.version === drawing.version
            ? { ...drawing, sceneData: local.sceneData }
            : drawing;
        if (!local || !local.dirty) {
          void saveLocalDrawing({
            id: drawing.id,
            title: drawing.title,
            folderId: drawing.folderId,
            visibility: "PRIVATE",
            sceneData: drawing.sceneData,
            version: drawing.version,
            dirty: false,
          });
        }
        value = { state: "ready", drawing: mergedDrawing, files };
        // TODO(agent/infra merge): DrawingMetaDTO.mode is typed in core.
        onBoardMode((drawing as { mode?: BoardMode | null }).mode ?? null);
        if (!cancelled) setInTrash(drawing.inTrash);
      } catch (err) {
        const local = await getLocalDrawing(drawingId).catch(() => undefined);
        if (local) {
          notify.warning("Working offline", {
            id: "offline-mode",
            description: "Loaded your local copy. Changes will sync when reconnected.",
          });
          value = {
            state: "ready",
            drawing: {
              id: local.id,
              title: local.title,
              folderId: local.folderId,
              version: local.version,
              isFavorite: false,
              thumbnailUrl: null,
              lastOpenedAt: local.updatedAt,
              createdAt: local.updatedAt,
              updatedAt: local.updatedAt,
              sceneData: local.sceneData,
              fileIds: [],
              inTrash: false,
            },
            files: [],
          };
        } else {
          const notFound = err instanceof ApiError && err.status === 404;
          value = { state: "error", notFound, message: err instanceof Error ? err.message : "Failed to load" };
        }
      }
      if (!cancelled && value.state === "ready") {
        // A prompt sent from the Home composer opens the agent panel prefilled.
        const key = `${PENDING_PROMPT_PREFIX}${drawingId}`;
        const pending = sessionStorage.getItem(key);
        if (pending) {
          sessionStorage.removeItem(key);
          setPendingPrompt(pending);
          setAiOpen(true);
        }
      }
      if (!cancelled) setResult({ key: loadKey, value });
    })();
    return () => {
      cancelled = true;
    };
  }, [drawingId, loadKey, onBoardMode]);

  const reload = () => {
    setStatus("saved");
    setReloadToken((t) => t + 1);
  };

  useEffect(() => {
    void actions.markOpened(drawingId);
  }, [actions, drawingId]);

  // Editor shortcuts, captured before the canvas sees them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (!e.shiftKey && key === "s") {
        e.preventDefault();
        e.stopPropagation();
        void editorRef.current?.flush();
      } else if (!e.shiftKey && e.key === ".") {
        e.preventDefault();
        e.stopPropagation();
        setFocusMode((f) => !f);
      } else if (e.shiftKey && key === "e") {
        e.preventDefault();
        e.stopPropagation();
        setFocusMode(false);
        setExportOpen(true);
      } else if (!e.shiftKey && key === "j") {
        e.preventDefault();
        e.stopPropagation();
        setAiOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, []);

  const onStatusChange = useCallback((s: SaveStatus) => {
    setStatus(s);
    if (s === "error") {
      notify.error("Couldn’t save changes", {
        id: "autosave-error",
        description: "Changes are kept locally. Click Retry or check your connection.",
      });
    } else if (s === "conflict") {
      notify.warning("Board changed elsewhere", {
        id: "autosave-conflict",
        description: "Choose whether to keep your changes or load the latest version.",
      });
    }
  }, []);

  const title = meta?.title ?? (load.state === "ready" ? load.drawing.title : "");
  const folderId = meta?.folderId ?? (load.state === "ready" ? load.drawing.folderId : null);
  const isFavorite = meta?.isFavorite ?? false;
  const visibility = meta?.visibility ?? (load.state === "ready" ? load.drawing.visibility ?? "PRIVATE" : "PRIVATE");
  const folderName = useWorkspace((s) => (folderId ? s.folders[folderId]?.name : undefined));

  useEffect(() => {
    if (title) document.title = `${title} · Outpost`;
  }, [title]);

  const doExport = async (format: "png" | "svg" | "json") => {
    try {
      await editorRef.current?.exportAs(format);
      notify.success(`Exported ${format.toUpperCase()}`, { id: `export-${format}` });
    } catch (err) {
      notifyError(err, "Export failed");
    }
  };

  const restore = async () => {
    try {
      await actions.restore("drawing", drawingId);
      const fresh = await api.getDrawing(drawingId).catch(() => null);
      setInTrash(fresh?.inTrash ?? false);
    } catch (err) {
      notifyError(err, "Couldn’t restore board");
    }
  };

  const ready = load.state === "ready";

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-app">
      {!focusMode && (
        <header className="relative z-10 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href={folderHref(folderId)}
                  aria-label={folderId ? "Back to folder" : "Back to workspace"}
                  className="grid size-9 shrink-0 place-items-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-panel hover:text-ink"
                >
                  <ArrowLeft className="size-4" strokeWidth={1.75} />
                </Link>
              </TooltipTrigger>
              <TooltipContent>Back to {folderId ? "folder" : "workspace"}</TooltipContent>
            </Tooltip>
            <Link href="/" aria-label="Outpost home" className="shrink-0 rounded-[12px] max-sm:hidden">
              <LogoTile withWordmark={false} className="lg:hidden" />
              <LogoTile className="max-lg:hidden" />
            </Link>

            <div className="flex min-w-0 items-center gap-1 font-mono text-[12.5px] text-ink-3">
              {ready ? (
                <>
                  <Link
                    href={folderHref(folderId)}
                    className="max-w-[14vw] shrink-0 truncate rounded-[6px] px-1 transition-colors hover:text-ink max-md:hidden"
                  >
                    {(folderName ?? workspaceName).toLowerCase()}
                  </Link>
                  <span aria-hidden className="text-ink-4 max-md:hidden">/</span>
                  {renaming ? (
                    <TitleEditor
                      value={title}
                      onCommit={(v) => {
                        setRenaming(false);
                        void actions.rename("drawing", drawingId, v);
                      }}
                      onCancel={() => setRenaming(false)}
                    />
                  ) : (
                    <button
                      type="button"
                      title="Rename"
                      onClick={() => setRenaming(true)}
                      className="min-w-0 truncate rounded-[6px] px-1 text-ink transition-colors hover:bg-panel"
                    >
                      {title.toLowerCase()}
                    </button>
                  )}
                </>
              ) : (
                <div className="h-3.5 w-44 animate-pulse rounded-full bg-muted" />
              )}
              {ready && meta && (
                <button
                  type="button"
                  aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
                  aria-pressed={isFavorite}
                  onClick={() => void actions.toggleFavorite(drawingId)}
                  className="grid size-7 shrink-0 place-items-center rounded-full transition-colors hover:bg-panel max-sm:hidden"
                >
                  <Star className={cn("size-3.5", isFavorite ? "fill-warning text-warning" : "text-ink-4")} strokeWidth={1.75} />
                </button>
              )}
            </div>
            {ready && <SaveIndicator status={status} updatedAt={meta?.updatedAt} onRetry={() => void editorRef.current?.retry()} />}
          </div>

          {ready && (
            <SegmentedControl
              label="Board view"
              options={viewOptions(labels)}
              value={view}
              onChange={setView}
              className="max-lg:order-last max-lg:mx-auto"
            />
          )}

          {ready && (
            <div className="flex shrink-0 items-center justify-end gap-2 lg:min-w-0">
              <div className="mr-1 flex items-center -space-x-1.5 max-sm:hidden" aria-label="People on this board">
                <Avatar name={workspaceName ? `${workspaceName} (you)` : "You"} />
                {peers.slice(0, 3).map((p) => (
                  <Avatar key={p.clientId} name={p.name} />
                ))}
                <Avatar name="AI agent" agent />
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    aria-label="Visual history"
                    aria-pressed={historyOpen}
                    onClick={() => setHistoryOpen((v) => !v)}
                    className={cn(
                      "grid size-9 place-items-center rounded-full transition-colors duration-150 max-sm:hidden",
                      historyOpen ? "bg-ink text-panel" : "text-ink-3 hover:bg-panel hover:text-ink",
                    )}
                  >
                    <Clock className="size-4" strokeWidth={1.75} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>Visual history</TooltipContent>
              </Tooltip>
              <DropdownMenu open={exportOpen} onOpenChange={setExportOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Export"
                    className="max-sm:hidden inline-flex h-9 items-center gap-1.5 rounded-full border border-border-strong bg-panel px-3.5 text-[13px] font-medium text-ink transition-colors duration-150 hover:bg-subtle"
                  >
                    <Download className="size-4" strokeWidth={1.75} /> <span className="max-sm:hidden">Export</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="font-mono text-[11px] font-medium text-muted-foreground">Download as</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => void doExport("png")}>
                    <ImageIcon /> PNG image
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void doExport("svg")}>
                    <ImageIcon /> SVG image
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void doExport("json")}>
                    <FileJson /> Board file (.json)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-semibold text-white transition-colors duration-150 hover:bg-accent-hover"
              >
                <Share2 className="size-4 sm:hidden" strokeWidth={1.75} />
                <span className="max-sm:sr-only">Share</span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="More actions"
                    className="grid size-9 place-items-center rounded-full text-ink-3 transition-colors duration-150 hover:bg-panel hover:text-ink"
                  >
                    <MoreHorizontal className="size-4" strokeWidth={1.75} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onSelect={() => setRenaming(true)}>
                    <Pencil /> Rename
                  </DropdownMenuItem>
                  <DropdownMenuItem className="sm:hidden" onSelect={() => void actions.toggleFavorite(drawingId)}>
                    <Star /> {isFavorite ? "Remove from favorites" : "Add to favorites"}
                  </DropdownMenuItem>
                  <DropdownMenuItem className="sm:hidden" onSelect={() => void doExport("png")}>
                    <Download /> Download PNG
                  </DropdownMenuItem>
                  <DropdownMenuItem className="sm:hidden" onSelect={() => void doExport("svg")}>
                    <Download /> Download SVG
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={async () => {
                      await editorRef.current?.flush();
                      void actions.duplicate(drawingId);
                    }}
                  >
                    <Copy /> Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setMoveTarget({ kind: "drawing", id: drawingId })}>
                    <FolderInput /> Move to…
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setHistoryOpen((v) => !v)}>
                    <Clock /> Visual history
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setFocusMode(true)}>
                    <Maximize2 /> Focus mode <DropdownMenuShortcut>⌘.</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
                    {resolvedTheme === "dark" ? <Sun /> : <Moon />} {resolvedTheme === "dark" ? "Light" : "Dark"} theme
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={async () => {
                      await editorRef.current?.flush();
                      void actions.trash("drawing", drawingId, pathname);
                    }}
                  >
                    <Trash2 /> Move to trash
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </header>
      )}

      {ready && readOnly && (
        <div role="status" className="mx-3 mb-3 flex shrink-0 items-center justify-center gap-2 rounded-full bg-muted px-4 py-2 text-[13px] text-ink-2">
          {role === "VIEWER" ? "You can view this board." : "You can view and comment on this board."}
        </div>
      )}

      {ready && inTrash && (
        <div className="mx-3 mb-3 flex shrink-0 items-center justify-center gap-3 rounded-full bg-changed px-4 py-2 text-[13px] text-changed-ink">
          <Trash2 className="size-4" /> This board is in the trash. Changes are still saved.
          <Button size="xs" variant="outline" onClick={() => void restore()}>
            <RotateCcw /> Restore
          </Button>
        </div>
      )}

      <div className={cn("relative min-h-0 flex-1 px-3 pb-3 max-lg:overflow-y-auto", focusMode && "pt-3")}>
        {load.state === "loading" && (
          <div className="dot-grid absolute inset-x-3 top-0 bottom-3 grid place-items-center rounded-[var(--radius-panel)] border border-border">
            <span className="flex items-center gap-2 rounded-full bg-panel px-3.5 py-1.5 font-mono text-[12px] text-ink-3 shadow-card">
              <Loader2 className="size-3.5 animate-spin" /> Opening board…
            </span>
          </div>
        )}
        {load.state === "error" && (
          <div className="mx-auto max-w-lg px-6 pt-20">
            <EmptyState
              art={<EmptyArt kind={load.notFound ? "search" : "board"} />}
              title={load.notFound ? "Board not found" : "Couldn’t open this board"}
              description={load.notFound ? "It may have been deleted permanently." : load.message}
            >
              {!load.notFound && (
                <Button size="sm" onClick={reload}>
                  <RefreshCw /> Try again
                </Button>
              )}
              <Button size="sm" variant="outline" asChild>
                <Link href="/">Back to Home</Link>
              </Button>
            </EmptyState>
          </div>
        )}
        {ready && (
          <DrawingEditor
            key={loadKey}
            ref={editorRef}
            drawing={{ ...load.drawing, title }}
            initialFiles={load.files}
            theme={resolvedTheme === "dark" ? "dark" : "light"}
            canvasMode={canvasMode}
            readOnly={readOnly}
            shareToken={shareToken}
            view={view}
            initialAiPrompt={pendingPrompt}
            updatedAt={meta?.updatedAt}
            saving={status === "saving"}
            historyOpen={historyOpen}
            onCloseHistory={() => setHistoryOpen(false)}
            commentsOpen={commentsOpen}
            onCloseComments={() => setCommentsOpen(false)}
            visibility={visibility}
            aiOpen={aiOpen}
            onToggleAi={() => setAiOpen((v) => !v)}
            onAiContextAction={() => setAiOpen(true)}
            onPeersChange={setPeers}
            onStatusChange={onStatusChange}
            onMetaChange={patchDrawing}
            onEmptyChange={setEmpty}
          />
        )}

        {/* Contextual: shown only on an empty canvas, never blocks drawing. */}
        {ready && empty && view !== "doc" && (
          <div
            className={cn(
              "pointer-events-none absolute top-[30%] left-3 z-[3] flex justify-center px-6 animate-in fade-in-0 duration-500 max-lg:right-3",
              view === "split" ? "lg:right-[444px] xl:right-[464px]" : "right-3",
            )}
          >
            <div className="max-w-sm text-center">
              <div className="text-[16px] font-semibold tracking-[-0.01em] text-ink">A blank board</div>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-3">
                Pick a tool, or press <Kbd>R</Kbd> box, <Kbd>O</Kbd> ellipse, <Kbd>A</Kbd> arrow, <Kbd>T</Kbd> text, or <Kbd>⌘J</Kbd> to make a diagram.
              </p>
            </div>
          </div>
        )}

        {/* Focus mode: the chrome collapses into one floating pill. */}
        {ready && focusMode && (
          <div className="absolute bottom-24 left-7 z-10 flex items-center gap-1.5 rounded-full border border-border bg-panel py-1 pr-1 pl-1 shadow-lift animate-in fade-in-0 slide-in-from-bottom-2">
            <Button variant="ghost" size="icon-sm" asChild aria-label="Back to workspace" className="rounded-full">
              <Link href={folderHref(folderId)}>
                <ArrowLeft />
              </Link>
            </Button>
            <span className="max-w-[40vw] truncate px-1 text-[13px] font-medium">{title}</span>
            <SaveIndicator compact status={status} onRetry={() => void editorRef.current?.retry()} />
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Exit focus mode" className="rounded-full" onClick={() => setFocusMode(false)}>
                  <Minimize2 />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Exit focus mode ⌘.</TooltipContent>
            </Tooltip>
          </div>
        )}
      </div>

      {ready && <ShareDialog open={shareOpen} drawingId={drawingId} onOpenChange={setShareOpen} onVisibilityChange={(v) => patchDrawing({ id: drawingId, visibility: v })} />}

      <AlertDialog open={status === "conflict"}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This board changed somewhere else</AlertDialogTitle>
            <AlertDialogDescription>
              A newer version was saved from another tab or window. Your recent changes here have not been saved. Choose which
              version to keep.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={reload}>Discard mine &amp; load latest</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={async () => {
                await editorRef.current?.forceOverwrite();
                toast.success("Your version was saved");
              }}
            >
              Keep mine (overwrite)
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
