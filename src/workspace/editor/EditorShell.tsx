"use client";

/**
 * Editor screen: a document-style shell (back, breadcrumbs, editable title,
 * save state, share/export) around the independent drawing engine. The shell
 * never reaches into Excalidraw; it talks to DrawingEditor through props and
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
  Check,
  Clock,
  CloudOff,
  Copy,
  Download,
  FileJson,
  FolderInput,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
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
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { ApiError, api } from "@/lib/api-client";
import { NAME_MAX, type DrawingDTO } from "@/lib/contracts";
import type { BinaryFileData } from "@excalidraw/excalidraw/types";
import { DrawingEditor, type CanvasMode, type DrawingEditorHandle } from "@/drawing/DrawingEditor";
import { loadFiles } from "@/drawing/files";
import type { SaveStatus } from "@/drawing/save-queue";
import { getLocalDrawing, saveLocalDrawing } from "@/local/persistence";
import { ShareDialog } from "@/collab/ShareDialog";
import type { AwarenessPeer } from "@/collab/yjs-room";
import { useWorkspace } from "../store";
import { useUi } from "../ui-store";
import { folderHref, reportError, useWorkspaceActions } from "../actions";
import { Breadcrumbs, EmptyArt, EmptyState, Kbd, LogoMark, relativeTime } from "../components/primitives";

type LoadResult =
  | { state: "loading" }
  | { state: "error"; notFound: boolean; message: string }
  | { state: "ready"; drawing: DrawingDTO; files: BinaryFileData[] };

/* ------------------------------------------------------------ Save state */

function SaveIndicator({ status, updatedAt, onRetry, compact = false }: { status: SaveStatus; updatedAt?: string; onRetry: () => void; compact?: boolean }) {
  const base = "flex h-7 items-center gap-1.5 rounded-md px-2 text-[12.5px] whitespace-nowrap";
  switch (status) {
    case "saved":
      return (
        <span className={cn(base, "text-muted-foreground")} role="status" title={updatedAt ? `Last saved ${relativeTime(updatedAt)}` : undefined}>
          <Check className="size-3.5 text-success" /> {compact ? "" : "Saved"}
          {compact && <span className="sr-only">Saved</span>}
        </span>
      );
    case "dirty":
      return (
        <span className={cn(base, "text-muted-foreground")} role="status">
          <span className="size-1.5 rounded-full bg-warning" /> {compact ? <span className="sr-only">Unsaved</span> : "Unsaved"}
        </span>
      );
    case "saving":
      return (
        <span className={cn(base, "text-muted-foreground")} role="status">
          <Loader2 className="size-3.5 animate-spin" /> {compact ? <span className="sr-only">Saving…</span> : "Saving…"}
        </span>
      );
    case "error":
      return (
        <button type="button" onClick={onRetry} className={cn(base, "text-destructive hover:bg-destructive/10")} role="status">
          <CloudOff className="size-3.5" /> Save failed · Retry
        </button>
      );
    case "conflict":
      return (
        <span className={cn(base, "text-destructive")} role="status">
          <AlertTriangle className="size-3.5" /> Conflict
        </span>
      );
  }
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
      className="h-7 max-w-[50vw] rounded-md bg-surface px-1.5 text-[13.5px] font-medium outline-none ring-2 ring-ring/60"
    />
  );
}

/* ------------------------------------------------------------------ Shell */

export function EditorShell({ drawingId }: { drawingId: string }) {
  const [reloadToken, setReloadToken] = useState(0);
  const loadKey = `${drawingId}:${reloadToken}`;
  const [result, setResult] = useState<{ key: string; value: LoadResult } | null>(null);
  const load: LoadResult = result?.key === loadKey ? result.value : { state: "loading" };
  const [status, setStatus] = useState<SaveStatus>("saved");
  const [renaming, setRenaming] = useState(false);
  const [empty, setEmpty] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [canvasMode, setCanvasMode] = useState<CanvasMode>("canvas");
  const [peers, setPeers] = useState<AwarenessPeer[]>([]);
  const [inTrash, setInTrash] = useState(false);
  const editorRef = useRef<DrawingEditorHandle>(null);
  const { resolvedTheme, setTheme } = useTheme();
  const actions = useWorkspaceActions();
  const pathname = usePathname();
  const meta = useWorkspace((s) => s.drawings[drawingId]);
  const patchDrawing = useWorkspace((s) => s.patchDrawing);
  const { setMoveTarget } = useUi.getState();

  // Load scene + binary files.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let value: LoadResult;
      try {
        const drawing = await api.getDrawing(drawingId);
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
        if (!cancelled) setInTrash(drawing.inTrash);
      } catch (err) {
        const local = await getLocalDrawing(drawingId).catch(() => undefined);
        if (local) {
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
      if (!cancelled) setResult({ key: loadKey, value });
    })();
    return () => {
      cancelled = true;
    };
  }, [drawingId, loadKey]);

  const reload = () => {
    setStatus("saved");
    setReloadToken((t) => t + 1);
  };

  useEffect(() => {
    void actions.markOpened(drawingId);
  }, [actions, drawingId]);

  // Editor shortcuts, captured before Excalidraw sees them.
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

  const onStatusChange = useCallback((s: SaveStatus) => setStatus(s), []);

  const title = meta?.title ?? (load.state === "ready" ? load.drawing.title : "");
  const folderId = meta?.folderId ?? (load.state === "ready" ? load.drawing.folderId : null);
  const isFavorite = meta?.isFavorite ?? false;
  const visibility = meta?.visibility ?? (load.state === "ready" ? load.drawing.visibility ?? "PRIVATE" : "PRIVATE");

  useEffect(() => {
    if (title) document.title = `${title} · SketchAI`;
  }, [title]);

  const doExport = async (format: "png" | "svg" | "json") => {
    try {
      await editorRef.current?.exportAs(format);
    } catch (err) {
      reportError(err, "Export failed");
    }
  };

  const restore = async () => {
    await actions.restore("drawing", drawingId);
    const fresh = await api.getDrawing(drawingId).catch(() => null);
    setInTrash(fresh?.inTrash ?? false);
  };

  const ready = load.state === "ready";

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
      {!focusMode && (
        <header className="relative z-10 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-hairline bg-surface px-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon-sm" asChild aria-label="Back to workspace">
                  <Link href={folderHref(folderId)}>
                    <ArrowLeft className="size-3.5" />
                  </Link>
                </Button>
              </TooltipTrigger>
              <TooltipContent>Back to {folderId ? "folder" : "workspace"}</TooltipContent>
            </Tooltip>
            <Link
              href="/"
              aria-label="SketchAI Home"
              className="hidden items-center gap-1.5 rounded px-1 py-0.5 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex"
            >
              <LogoMark className="size-4.5 text-brand" />
              <span className="text-[13px] font-semibold tracking-tight text-foreground">SketchAI</span>
            </Link>
            <span aria-hidden className="mx-0.5 hidden h-3.5 w-px bg-hairline sm:block" />

            <div className="flex min-w-0 items-center gap-1">
              {ready ? (
                <Breadcrumbs
                  folderId={folderId}
                  className="min-w-0 max-md:[&_li:not(:nth-last-child(-n+1))]:hidden"
                  current={
                    renaming ? (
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
                        className="-mx-1 max-w-[28vw] truncate rounded px-1.5 py-0.5 font-editorial text-[19px] leading-none font-normal tracking-tight text-foreground outline-none hover:bg-sunken focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {title}
                      </button>
                    )
                  }
                />
              ) : (
                <div className="h-3.5 w-44 animate-pulse rounded bg-sunken" />
              )}
              {ready && meta && (
                <button
                  type="button"
                  aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
                  aria-pressed={isFavorite}
                  onClick={() => void actions.toggleFavorite(drawingId)}
                  className="grid size-6 shrink-0 place-items-center rounded outline-none hover:bg-sunken focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Star className={cn("size-3 transition-transform", isFavorite ? "fill-warning text-warning" : "text-faint")} />
                </button>
              )}
            </div>
          </div>

          {/* Center: Canvas | Board | Slides mode switcher */}
          {ready && (
            <div
              role="tablist"
              aria-label="Workspace mode"
              className="hidden items-center gap-0.5 rounded-lg border border-hairline bg-sunken/40 p-0.5 md:flex"
            >
              {(["canvas", "board", "slides"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={canvasMode === m}
                  onClick={() => setCanvasMode(m)}
                  className={cn(
                    "rounded-md px-2.5 py-0.5 text-[11.5px] font-medium capitalize transition-colors",
                    canvasMode === m
                      ? "border border-brand/40 bg-surface text-foreground"
                      : "border border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {m}
                </button>
              ))}
            </div>
          )}

          {ready && (
            <div className="flex flex-1 shrink-0 items-center justify-end gap-1.5">
              <SaveIndicator compact status={status} updatedAt={meta?.updatedAt} onRetry={() => void editorRef.current?.retry()} />
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-testid="visibility-badge"
                    onClick={() => setShareOpen(true)}
                    className={cn(
                      "hidden items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors sm:inline-flex",
                      visibility === "SHARED"
                        ? "border-brand/30 bg-brand-soft text-brand-ink"
                        : "border-hairline bg-sunken/60 text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {visibility === "SHARED" ? <Globe className="size-3" /> : <Lock className="size-3" />}
                    {visibility === "SHARED" ? "Shared" : "Private"}
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {visibility === "SHARED" ? "Shared collaborative room" : "Private to your local workspace"}
                </TooltipContent>
              </Tooltip>
              {peers.length > 0 && (
                <div className="hidden items-center -space-x-1.5 md:flex" aria-label="Collaborators">
                  {peers.slice(0, 4).map((p) => (
                    <span
                      key={p.clientId}
                      title={p.name}
                      style={{ backgroundColor: p.color }}
                      className="grid size-6 place-items-center rounded-full border-2 border-surface text-[10px] font-semibold text-white"
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </span>
                  ))}
                </div>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant={commentsOpen ? "secondary" : "ghost"}
                    size="icon-sm"
                    aria-label="Comments"
                    onClick={() => setCommentsOpen((v) => !v)}
                  >
                    <MessageSquare className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Comments</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant={historyOpen ? "secondary" : "ghost"}
                    size="icon-sm"
                    aria-label="Visual history"
                    onClick={() => setHistoryOpen((v) => !v)}
                  >
                    <Clock className="size-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Visual history</TooltipContent>
              </Tooltip>
              <Button variant="outline" size="xs" aria-label="Share" onClick={() => setShareOpen(true)} className="max-sm:hidden">
                <Share2 className="size-3.5" /> Share
              </Button>
              <DropdownMenu open={exportOpen} onOpenChange={setExportOpen}>
                <DropdownMenuTrigger asChild>
                  <Button variant="brand" size="sm" aria-label="Export">
                    <Download /> <span className="max-sm:hidden">Export</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">Download as</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => void doExport("png")}>
                    <ImageIcon /> PNG image
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void doExport("svg")}>
                    <ImageIcon /> SVG image
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void doExport("json")}>
                    <FileJson /> Excalidraw file (.excalidraw)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label="More actions">
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onSelect={() => setRenaming(true)}>
                    <Pencil /> Rename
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

      {ready && inTrash && (
        <div className="flex shrink-0 items-center justify-center gap-3 border-b border-hairline bg-brand-soft px-4 py-2 text-[13px] text-brand-ink">
          <Trash2 className="size-4" /> This drawing is in the trash. Changes are still saved.
          <Button size="xs" variant="outline" onClick={() => void restore()}>
            <RotateCcw /> Restore
          </Button>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {load.state === "loading" && (
          <div className="paper-dots absolute inset-0 grid place-items-center">
            <span className="flex items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-[13px] text-muted-foreground shadow-card ring-1 ring-hairline">
              <Loader2 className="size-3.5 animate-spin" /> Opening drawing…
            </span>
          </div>
        )}
        {load.state === "error" && (
          <div className="mx-auto max-w-lg px-6 pt-20">
            <EmptyState
              art={<EmptyArt kind={load.notFound ? "search" : "board"} />}
              title={load.notFound ? "Drawing not found" : "Couldn’t open this drawing"}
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
        {ready && empty && (
          <div className="pointer-events-none absolute inset-x-0 top-[38%] z-[3] flex justify-center px-6 animate-in fade-in-0 duration-500">
            <div className="max-w-sm text-center">
              <div className="font-display text-[15px] font-semibold text-foreground/80">A blank canvas</div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
                Pick a tool on the left, or press <Kbd>R</Kbd> rectangle, <Kbd>O</Kbd> ellipse, <Kbd>A</Kbd> arrow, <Kbd>T</Kbd> text, or <Kbd>⌘J</Kbd> for AI Create.
              </p>
            </div>
          </div>
        )}

        {/* Focus mode: the chrome collapses into one floating pill. */}
        {ready && focusMode && (
          <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-full bg-surface py-1 pr-1 pl-1 shadow-float ring-1 ring-hairline animate-in fade-in-0 slide-in-from-bottom-2">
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

      <ShareDialog
        open={shareOpen}
        drawingId={drawingId}
        onOpenChange={setShareOpen}
        onVisibilityChange={(v) => patchDrawing({ id: drawingId, visibility: v })}
      />

      <AlertDialog open={status === "conflict"}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This drawing changed somewhere else</AlertDialogTitle>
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
