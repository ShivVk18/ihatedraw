"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ImagePlus, Pin, PinOff, Trash2, X } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@outpost/ui/components/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@outpost/ui/components/dialog";
import { DESCRIPTION_MAX, FOLDER_COLORS, FOLDER_ICONS } from "@outpost/core/contracts";
import { cn } from "@outpost/ui/lib/utils";
import { useWorkspace } from "../store";
import { useUi } from "../ui-store";
import { countLabel, folderSummary } from "../tree";
import { useWorkspaceActions } from "../actions";
import { FOLDER_ICON_MAP, FolderGlyph, absoluteTime, relativeTime, toneStyle } from "./primitives";

/**
 * Text that edits in place. Enter commits (Shift+Enter adds a line when
 * `multiline`), Escape cancels, blur commits.
 */
export function EditableText({
  value,
  placeholder,
  onCommit,
  multiline = false,
  maxLength,
  className,
  inputClassName,
  label,
}: {
  value: string;
  placeholder: string;
  onCommit: (v: string) => void;
  multiline?: boolean;
  maxLength?: number;
  className?: string;
  inputClassName?: string;
  label: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing) return;
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  // Auto-grow.
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [draft, editing]);

  const finish = (commit: boolean) => {
    setEditing(false);
    const next = multiline ? draft.trim() : draft.replace(/\s+/g, " ").trim();
    if (commit && next !== value && (multiline || next)) onCommit(next);
  };

  if (editing) {
    return (
      <textarea
        ref={ref}
        aria-label={label}
        rows={1}
        value={draft}
        maxLength={maxLength}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => finish(true)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") finish(false);
          if (e.key === "Enter" && (!multiline || !e.shiftKey)) {
            e.preventDefault();
            finish(true);
          }
        }}
        className={cn(
          "-mx-1.5 block w-[calc(100%+0.75rem)] resize-none rounded-md bg-surface px-1.5 outline-none ring-2 ring-ring/60",
          className,
          inputClassName,
        )}
      />
    );
  }
  return (
    <button
      type="button"
      title={`Edit ${label.toLowerCase()}`}
      onClick={() => {
        setDraft(value);
        setEditing(true);
      }}
      className={cn(
        "-mx-1.5 block w-[calc(100%+0.75rem)] rounded-md px-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
        !value && "text-faint",
        className,
      )}
    >
      {value || placeholder}
    </button>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 text-[11.5px] font-medium text-muted-foreground">{children}</div>;
}

/** Colour, icon, cover and description of a folder. Every control saves immediately. */
export function FolderAppearanceEditor({ folderId, showDescription = true }: { folderId: string; showDescription?: boolean }) {
  const folder = useWorkspace((s) => s.folders[folderId]);
  const actions = useWorkspaceActions();
  if (!folder) return null;

  return (
    <div className="space-y-5">
      {showDescription && (
        <div>
          <Label>Description</Label>
          <EditableText
            label="Description"
            value={folder.description}
            placeholder="What is this folder for?"
            multiline
            maxLength={DESCRIPTION_MAX}
            onCommit={(v) => void actions.updateFolder(folderId, { description: v })}
            className="min-h-8 py-1.5 text-[13px] leading-relaxed"
          />
        </div>
      )}

      <div>
        <Label>Colour</Label>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Folder colour">
          {FOLDER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={folder.color === c}
              aria-label={c}
              title={c[0].toUpperCase() + c.slice(1)}
              style={toneStyle(c)}
              onClick={() => void actions.updateFolder(folderId, { color: c })}
              className="tone grid size-7 place-items-center rounded-full bg-(--tone) text-white outline-none ring-offset-2 ring-offset-surface transition-transform hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring aria-checked:ring-2 aria-checked:ring-(--tone)"
            >
              {folder.color === c && <Check className="size-3.5" strokeWidth={3} />}
            </button>
          ))}
        </div>
      </div>

      <div>
        <Label>Icon</Label>
        <div className="grid grid-cols-8 gap-1" role="radiogroup" aria-label="Folder icon">
          {FOLDER_ICONS.map((key) => {
            const Icon = FOLDER_ICON_MAP[key];
            const selected = folder.icon === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={key}
                title={key}
                style={toneStyle(folder.color)}
                onClick={() => void actions.updateFolder(folderId, { icon: key })}
                className={cn(
                  "tone grid aspect-square place-items-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                  selected && "bg-(--tone-soft) text-(--tone-ink) ring-1 ring-(--tone-line) hover:bg-(--tone-soft) hover:text-(--tone-ink)",
                )}
              >
                <Icon className="size-4" />
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <Label>Cover image</Label>
        {folder.coverUrl ? (
          <div className="group relative overflow-hidden rounded-md ring-1 ring-hairline">
            {/* eslint-disable-next-line @next/next/no-img-element -- versioned API image */}
            <img src={folder.coverUrl} alt="Folder cover" className="h-24 w-full object-cover" />
            <div className="absolute right-1.5 bottom-1.5 flex gap-1">
              <Button size="xs" variant="outline" onClick={() => void actions.chooseCover(folderId)}>
                <ImagePlus /> Replace
              </Button>
              <Button size="xs" variant="outline" aria-label="Remove cover" onClick={() => void actions.removeCover(folderId)}>
                <X />
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void actions.chooseCover(folderId)}
            style={toneStyle(folder.color)}
            className="tone flex h-16 w-full items-center justify-center gap-2 rounded-md border border-dashed border-(--tone-line) bg-(--tone-wash) text-[12.5px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ImagePlus className="size-4" /> Add a cover image
          </button>
        )}
      </div>
    </div>
  );
}

/** Right-hand panel on a folder page: identity, stats and appearance. */
export function FolderDetailsPanel({ folderId }: { folderId: string }) {
  const folder = useWorkspace((s) => s.folders[folderId]);
  const summary = useWorkspace(useShallow((s) => {
    const x = folderSummary(s.folders, s.drawings, folderId);
    return { folderCount: x.folderCount, drawingCount: x.drawingCount, lastModified: x.lastModified };
  }));
  const setOpen = useUi((s) => s.setDetailsOpen);
  const actions = useWorkspaceActions();
  if (!folder) return null;

  const rows: [string, string][] = [
    ["Contents", countLabel(summary.drawingCount, summary.folderCount)],
    ["Last change", summary.lastModified ? relativeTime(summary.lastModified) : "—"],
    ["Created", absoluteTime(folder.createdAt)],
  ];

  return (
    <aside
      aria-label="Folder details"
      className="flex w-[300px] shrink-0 flex-col border-l border-hairline bg-surface max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-30 max-lg:shadow-float animate-in duration-200 slide-in-from-right-4 fade-in-0"
    >
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-hairline pr-2 pl-4">
        <span className="text-[13px] font-semibold">Details</span>
        <Button variant="ghost" size="icon-sm" aria-label="Close details" onClick={() => setOpen(false)}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-4">
        <div className="flex items-center gap-3">
          <FolderGlyph color={folder.color} icon={folder.icon} size="lg" />
          <div className="min-w-0">
            <div className="truncate font-display text-[15px] font-semibold">{folder.name}</div>
            <div className="text-[12px] text-muted-foreground">Folder</div>
          </div>
        </div>
        <dl className="space-y-2 text-[12.5px]">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="truncate text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="h-px bg-hairline" />
        <FolderAppearanceEditor folderId={folderId} />
        <div className="h-px bg-hairline" />
        <div className="flex flex-col gap-1.5">
          <Button variant="outline" size="sm" className="justify-start" onClick={() => void actions.togglePin(folderId)}>
            {folder.isPinned ? <PinOff /> : <Pin />} {folder.isPinned ? "Unpin from Home" : "Pin to Home"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="justify-start text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => void actions.trash("folder", folderId, window.location.pathname)}
          >
            <Trash2 /> Move to trash
          </Button>
        </div>
      </div>
    </aside>
  );
}

/** "Customize…" from any folder menu. */
export function CustomizeFolderDialog() {
  const target = useUi((s) => s.customizeTarget);
  const setTarget = useUi((s) => s.setCustomizeTarget);
  const folder = useWorkspace((s) => (target ? s.folders[target] : undefined));
  return (
    <Dialog open={Boolean(target && folder)} onOpenChange={(open) => !open && setTarget(null)}>
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <div className="flex items-center gap-3">
            {folder && <FolderGlyph color={folder.color} icon={folder.icon} size="lg" />}
            <div className="min-w-0">
              <DialogTitle className="truncate font-display">{folder?.name}</DialogTitle>
              <DialogDescription>Changes are saved as you make them.</DialogDescription>
            </div>
          </div>
        </DialogHeader>
        {target && <FolderAppearanceEditor folderId={target} />}
      </DialogContent>
    </Dialog>
  );
}
