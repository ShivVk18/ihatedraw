"use client";

import { useState } from "react";
import { FileText, Link2, Plus, Trash2 } from "lucide-react";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";

export interface ObjectReference {
  id: string;
  kind: "note" | "link";
  title: string;
  value: string;
}

export interface ReferenceAttachmentsProps {
  element: ExcalidrawElement;
  onUpdateCustomData: (customData: Record<string, unknown>) => void;
}

export function ReferenceAttachments({ element, onUpdateCustomData }: ReferenceAttachmentsProps) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [value, setValue] = useState("");

  const customData = (element.customData ?? {}) as Record<string, unknown>;
  const refs = Array.isArray(customData.references) ? (customData.references as ObjectReference[]) : [];

  const addRef = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !value.trim()) return;
    const isUrl = /^https?:\/\//i.test(value.trim());
    const next: ObjectReference = {
      id: `ref_${Math.random().toString(36).slice(2, 8)}`,
      kind: isUrl ? "link" : "note",
      title: title.trim() || (isUrl ? "Reference link" : "Note"),
      value: value.trim(),
    };
    onUpdateCustomData({ ...customData, references: [...refs, next] });
    setTitle("");
    setValue("");
    setAdding(false);
  };

  const removeRef = (id: string) => {
    onUpdateCustomData({ ...customData, references: refs.filter((r) => r.id !== id) });
  };

  return (
    <div className="space-y-2 border-t border-hairline pt-3">
      <div className="flex items-center justify-between">
        <span className="text-[10.5px] font-semibold tracking-wider text-faint uppercase">
          References ({refs.length})
        </span>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-brand-ink hover:underline"
        >
          <Plus className="size-3" /> Attach
        </button>
      </div>

      {adding && (
        <form onSubmit={addRef} className="space-y-1.5 rounded border border-hairline bg-sunken/50 p-2">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (e.g. API Spec)"
            className="h-7 w-full rounded border border-hairline bg-surface px-2 text-[11.5px] outline-none"
          />
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="URL or short note…"
            className="h-7 w-full rounded border border-hairline bg-surface px-2 text-[11.5px] outline-none"
          />
          <div className="flex justify-end gap-1">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-brand px-2 py-0.5 text-[11px] font-medium text-primary-foreground"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {refs.length > 0 && (
        <div className="space-y-1">
          {refs.map((r) => (
            <div
              key={r.id}
              className="flex items-start justify-between gap-2 rounded border border-hairline bg-sunken/30 px-2 py-1.5 text-[11.5px]"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1 font-medium text-foreground">
                  {r.kind === "link" ? <Link2 className="size-3 shrink-0 text-brand-ink" /> : <FileText className="size-3 shrink-0 text-muted-foreground" />}
                  <span className="truncate">{r.title}</span>
                </div>
                {r.value && (
                  r.kind === "link" ? (
                    <a
                      href={r.value}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate text-[10.5px] text-brand-ink underline"
                    >
                      {r.value}
                    </a>
                  ) : (
                    <p className="mt-0.5 text-[10.5px] text-muted-foreground">{r.value}</p>
                  )
                )}
              </div>
              <button
                type="button"
                aria-label={`Remove ${r.title}`}
                onClick={() => removeRef(r.id)}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
