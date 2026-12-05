import * as React from "react";
import { cn } from "../lib/utils";

/** 11px JetBrains Mono label. `case` picks UPPERCASE (tracked) or lowercase. */
export function MonoLabel({
  case: casing = "upper",
  tone = "muted",
  className,
  ...props
}: React.ComponentProps<"span"> & { case?: "upper" | "lower" | "none"; tone?: "muted" | "ink" | "accent" | "faint" }) {
  return (
    <span
      data-slot="mono-label"
      className={cn(
        "type-label",
        casing === "upper" && "uppercase",
        casing === "lower" && "lowercase tracking-[0.02em]",
        casing === "none" && "tracking-normal",
        tone === "muted" && "text-ink-3",
        tone === "faint" && "text-ink-4",
        tone === "ink" && "text-ink",
        tone === "accent" && "text-accent",
        className,
      )}
      {...props}
    />
  );
}
