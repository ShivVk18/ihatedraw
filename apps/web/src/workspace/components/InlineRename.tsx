"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@sketchdoc/ui/lib/utils";
import { NAME_MAX } from "@sketchdoc/core/contracts";

interface Props {
  value: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  className?: string;
}

/** Text field that commits on Enter/blur and cancels on Escape (VS Code style). */
export function InlineRename({ value, onCommit, onCancel, className }: Props) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (commit && draft.trim() && draft.trim() !== value) onCommit(draft.trim());
    else onCancel();
  };

  return (
    <input
      ref={ref}
      value={draft}
      maxLength={NAME_MAX}
      aria-label="New name"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => finish(true)}
      onClick={(e) => {
        // Rendered inside links: don't navigate when clicking into the field.
        e.preventDefault();
        e.stopPropagation();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(true);
        if (e.key === "Escape") finish(false);
      }}
      className={cn(
        "h-6 w-full min-w-0 rounded-sm border border-ring bg-background px-1.5 text-sm outline-none ring-2 ring-ring/30",
        className,
      )}
    />
  );
}
