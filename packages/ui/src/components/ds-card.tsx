import * as React from "react";
import { cn } from "../lib/utils";

/** White content card: radius 16–20, soft shadow, optional 1px hover lift. */
export function Card({
  interactive = false,
  className,
  ...props
}: React.ComponentProps<"div"> & { interactive?: boolean }) {
  return (
    <div
      data-slot="ds-card"
      className={cn(
        "rounded-[var(--radius-card)] border border-border bg-panel shadow-card",
        interactive && "transition-[transform,box-shadow] duration-150 ease-out hover:-translate-y-px hover:shadow-lift",
        className,
      )}
      {...props}
    />
  );
}
