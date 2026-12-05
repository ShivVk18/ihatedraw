import * as React from "react";
import { cn } from "../lib/utils";

export type StatusTone = "synced" | "changed" | "none" | "error" | "accent";

const TONES: Record<StatusTone, string> = {
  synced: "bg-synced text-synced-ink",
  changed: "bg-changed text-changed-ink",
  none: "bg-none text-none-ink",
  error: "bg-destructive/10 text-destructive",
  accent: "bg-accent-soft text-accent-hover",
};

/** Pill status chip in mono type, with an optional leading dot. */
export function StatusChip({
  tone = "none",
  dot = true,
  className,
  children,
  ...props
}: React.ComponentProps<"span"> & { tone?: StatusTone; dot?: boolean }) {
  return (
    <span
      data-slot="status-chip"
      data-tone={tone}
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-mono text-[11px] leading-none font-medium whitespace-nowrap",
        TONES[tone],
        className,
      )}
      {...props}
    >
      {dot && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
