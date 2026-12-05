"use client";

import { useEffect, useState } from "react";
import { MessageSquare, Send, X } from "lucide-react";
import type { DrawingCommentDTO } from "@outpost/core/contracts";
import { Button } from "@outpost/ui/components/button";
import { ScrollArea } from "@outpost/ui/components/scroll-area";

export interface CommentsOverlayProps {
  open: boolean;
  drawingId: string;
  anchorPos: { x: number; y: number } | null;
  onClose: () => void;
}

export function CommentsOverlay({ open, drawingId, anchorPos, onClose }: CommentsOverlayProps) {
  const [comments, setComments] = useState<DrawingCommentDTO[]>([]);
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void fetch(`/api/drawings/${drawingId}/comments`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data: DrawingCommentDTO[]) => {
        if (!cancelled) setComments(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, drawingId]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || posting) return;
    setPosting(true);
    try {
      const res = await fetch(`/api/drawings/${drawingId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          authorName: "Studio User",
          body: body.trim(),
          x: anchorPos?.x ?? 0,
          y: anchorPos?.y ?? 0,
        }),
      });
      if (res.ok) {
        const created = (await res.json()) as DrawingCommentDTO;
        setComments((prev) => [...prev, created]);
        setBody("");
      }
    } finally {
      setPosting(false);
    }
  };

  return (
    <aside
      aria-label="Object Comments"
      className="z-20 flex h-full w-72 shrink-0 flex-col border-l border-hairline bg-surface select-none"
    >
      <div className="flex items-center justify-between border-b border-hairline px-3 py-2">
        <div className="flex items-center gap-1.5 text-[12px] font-semibold">
          <MessageSquare className="size-3.5 text-muted-foreground" />
          <span>Comments ({comments.length})</span>
        </div>
        <button
          type="button"
          aria-label="Close comments"
          onClick={onClose}
          className="grid size-6 place-items-center rounded text-muted-foreground hover:bg-sunken hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <ScrollArea className="flex-1">
        {comments.length === 0 ? (
          <div className="px-4 py-10 text-center text-[12px] text-muted-foreground">
            {anchorPos
              ? "Add a comment anchored to the selected object."
              : "No comments yet. Select an object or post a note below."}
          </div>
        ) : (
          <div className="divide-y divide-hairline">
            {comments.map((c) => (
              <div key={c.id} className="space-y-1 p-3 text-[12px]">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-foreground">{c.authorName}</span>
                  <span className="font-mono text-[10px] text-faint">
                    {Math.round(c.x)},{Math.round(c.y)}
                  </span>
                </div>
                <p className="leading-relaxed text-foreground/85">{c.body}</p>
              </div>
            ))}
          </div>
        )}
      </ScrollArea>

      <form onSubmit={submit} className="flex items-center gap-1.5 border-t border-hairline p-2">
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={anchorPos ? "Comment on selection…" : "Add a canvas comment…"}
          className="h-8 min-w-0 flex-1 rounded border border-hairline bg-sunken/40 px-2 text-[12px] outline-none focus:border-brand"
        />
        <Button type="submit" size="icon-sm" variant="brand" disabled={!body.trim() || posting} aria-label="Post comment">
          <Send className="size-3.5" />
        </Button>
      </form>
    </aside>
  );
}
